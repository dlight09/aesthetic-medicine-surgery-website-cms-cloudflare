import type { APIRoute } from 'astro';
import { requireCmsAuth } from '@/lib/cms/auth';
import { updateBookingStatus, type BookingStatus } from '@/lib/cms/bookings';
import { isJsonObject } from '@/lib/json';

function isBookingStatus(value: unknown): value is BookingStatus {
  return value === 'nouveau' || value === 'contacte' || value === 'planifie' || value === 'cloture';
}

export const PUT: APIRoute = async (context) => {
  const auth = requireCmsAuth(context);
  if (auth) return auth;

  const id = context.params.id;
  if (!id) return new Response('Missing id', { status: 400 });
  const body = await context.request.json().catch(() => null);
  if (!isJsonObject(body)) return new Response('Invalid payload', { status: 400 });
  const { status, expected_updated_at: expectedUpdatedAt } = body;
  if (!isBookingStatus(status) || typeof expectedUpdatedAt !== 'string' || !expectedUpdatedAt) {
    return new Response('Invalid payload', { status: 400 });
  }

  const updated = await updateBookingStatus(id, status, expectedUpdatedAt);
  return new Response(JSON.stringify(updated), {
    headers: { 'content-type': 'application/json' },
  });
};
