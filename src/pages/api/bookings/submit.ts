import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { env } from 'cloudflare:workers';
import { getDatabase, getMediaBucket } from '@/lib/cms/db';
import { isCmsAuthed } from '@/lib/cms/auth';
import { interventionCategoryKeys } from '@/lib/interventions';
import { sendBookingNotification } from '@/lib/booking-notification';

const allowedTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);
const maxPhotos = 5;
const maxPhotoSize = 3 * 1024 * 1024;
const requiredFields = [
  'fullName', 'email', 'phone', 'message', 'age', 'weightKg', 'heightCm',
  'medicalHistory', 'dailyMedications', 'smokingStatus', 'interventionCategory',
];

function readText(value: FormDataEntryValue | null, maxLength: number) {
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
}

function readOptionalNumber(value: string, max: number) {
  if (!value) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number <= max ? number : NaN;
}

function readOptionalDate(value: string) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
    ? value
    : undefined;
}

export const POST: APIRoute = async (context) => {
  const origin = context.request.headers.get('origin');
  if (origin !== context.url.origin) return new Response('Forbidden', { status: 403 });

  const form = await context.request.formData();
  const values = Object.fromEntries(
    requiredFields.map((field) => [field, form.get(field)]),
  ) as Record<string, FormDataEntryValue | null>;
  const fullName = readText(values.fullName, 120);
  const email = readText(values.email, 254).toLowerCase();
  const phone = readText(values.phone, 40);
  const message = readText(values.message, 3000);
  const age = readOptionalNumber(readText(values.age, 8), 120);
  const weightKg = readOptionalNumber(readText(values.weightKg, 12), 500);
  const heightCm = readOptionalNumber(readText(values.heightCm, 12), 300);
  const medicalHistory = readText(values.medicalHistory, 3000);
  const dailyMedications = readText(values.dailyMedications, 3000);
  const smokingStatus = readText(values.smokingStatus, 3);
  const interventionCategory = readText(values.interventionCategory, 80);
  const desiredDate = readOptionalDate(readText(form.get('desiredDate'), 10));
  const consent = form.get('consent') === 'on';
  const website = readText(form.get('website'), 200);
  const photos = form.getAll('photos');

  if (website) return new Response(null, { status: 204 });
  if (
    !fullName || !/^\S+@\S+\.\S+$/.test(email) || !phone || !message ||
    age === null || weightKg === null || heightCm === null ||
    !medicalHistory || !dailyMedications || !smokingStatus ||
    !interventionCategory || !consent
  ) {
    return new Response('Veuillez renseigner tous les champs obligatoires et accepter le traitement de vos informations.', { status: 400 });
  }
  if (!interventionCategoryKeys.includes(interventionCategory as (typeof interventionCategoryKeys)[number])) {
    return new Response('Sélectionnez un type de chirurgie valide.', { status: 400 });
  }
  if (desiredDate === undefined) return new Response('La date souhaitée n’est pas valide.', { status: 400 });
  if (Number.isNaN(age) || Number.isNaN(weightKg) || Number.isNaN(heightCm)) {
    return new Response('L’âge, le poids et la taille doivent être des nombres positifs valides.', { status: 400 });
  }
  if (!['yes', 'no'].includes(smokingStatus)) {
    return new Response('Les informations médicales sélectionnées ne sont pas valides.', { status: 400 });
  }
  if (!photos.length) return new Response('Veuillez joindre au moins une photo.', { status: 400 });
  if (photos.length > maxPhotos) return new Response(`Vous pouvez joindre jusqu'à ${maxPhotos} photos.`, { status: 400 });
  if (!photos.every((photo) => photo instanceof File && allowedTypes.has(photo.type) && photo.size > 0 && photo.size <= maxPhotoSize)) {
    return new Response('Les photos doivent être au format JPG, PNG ou WebP et ne pas dépasser 3 Mo.', { status: 400 });
  }

  const isPagesHost = context.url.hostname.endsWith('.pages.dev');
  if (
    env.BLOG_PREVIEW_SERIES_2 === 'true' ||
    (isPagesHost && (context.url.origin !== env.SITE_URL || !isCmsAuthed(context)))
  ) {
    return new Response('Les demandes ne sont pas enregistrées dans cet environnement de prévisualisation.', { status: 503 });
  }

  const bookingId = randomUUID();
  const now = new Date().toISOString();
  const database = getDatabase();
  await database
    .prepare(
      `INSERT INTO booking_requests (
        id, full_name, email, phone, message, age, weight_kg, height_cm,
        medical_history, daily_medications, smoking_status, intervention_category,
        desired_date, photo_paths, consent_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
    )
    .bind(
      bookingId, fullName, email, phone, message, age, weightKg, heightCm,
      medicalHistory, dailyMedications, smokingStatus, interventionCategory,
      desiredDate, now, now, now,
    )
    .run();

  if (!isPagesHost) {
    try {
      await sendBookingNotification();
    } catch {
      console.error('Booking notification failed; check the email configuration and provider logs.');
    }
  }

  const bucket = getMediaBucket();
  const uploaded: string[] = [];
  try {
    for (const [index, photo] of photos.entries()) {
      if (!(photo instanceof File)) throw new Error('Invalid booking photo');
      const extension = allowedTypes.get(photo.type);
      if (!extension) throw new Error('Invalid booking photo type');
      const path = `requests/${bookingId}/${index + 1}-${randomUUID()}.${extension}`;
      await bucket.put(path, await photo.arrayBuffer(), {
        httpMetadata: { contentType: photo.type, contentDisposition: 'inline' },
      });
      uploaded.push(path);
    }
    await database
      .prepare('UPDATE booking_requests SET photo_paths = ?, updated_at = ? WHERE id = ?')
      .bind(JSON.stringify(uploaded), new Date().toISOString(), bookingId)
      .run();
  } catch {
    await Promise.all(uploaded.map((path) => bucket.delete(path)));
    return new Response('Votre demande est enregistrée, mais les photos n’ont pas pu être envoyées. Veuillez contacter le cabinet sans renvoyer le formulaire.', { status: 500 });
  }

  return Response.json({ id: bookingId }, { status: 201 });
};
