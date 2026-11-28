import { getDatabase, parseJson, queryAll, queryFirst } from '@/lib/cms/db';
import { getCmsActor } from '@/lib/cms/actor';

export type BookingStatus = 'nouveau' | 'contacte' | 'planifie' | 'cloture';

export type BookingRequest = {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  message: string;
  age: number | null;
  weight_kg: number | null;
  height_cm: number | null;
  has_medical_history: boolean | null;
  medical_history: string | null;
  previous_surgeries: string | null;
  daily_medications: string | null;
  smoking_status: 'yes' | 'no' | null;
  intervention_category: string | null;
  desired_date: string | null;
  photo_paths: string[];
  consent_at: string;
  status: BookingStatus;
  created_at: string;
  updated_at: string;
};

type StoredBooking = Omit<BookingRequest, 'photo_paths' | 'has_medical_history'> & {
  photo_paths: string;
  has_medical_history: number | null;
  [key: string]: unknown;
};

function fromStored(item: StoredBooking): BookingRequest {
  return {
    ...item,
    photo_paths: parseJson(item.photo_paths, []),
    has_medical_history:
      item.has_medical_history === null ? null : item.has_medical_history === 1,
  };
}

export async function listBookingRequests() {
  const rows = await queryAll<StoredBooking>(
    'SELECT * FROM booking_requests ORDER BY created_at DESC',
  );
  return rows.map(fromStored);
}

export async function getBookingRequest(id: string) {
  const row = await queryFirst<StoredBooking>(
    'SELECT * FROM booking_requests WHERE id = ?',
    id,
  );
  return row ? fromStored(row) : null;
}

export async function getBookingPhotoUrls(paths: string[], bookingId: string) {
  return paths.map((path) =>
    `/api/cms/bookings/photo?bookingId=${encodeURIComponent(bookingId)}&path=${encodeURIComponent(path)}`,
  );
}

export async function updateBookingStatus(
  id: string,
  status: BookingStatus,
  expectedUpdatedAt: string,
) {
  const actor = await getCmsActor(['admin', 'intake']);
  const current = await getBookingRequest(id);
  if (!current) throw new Error('booking_request_not_found');
  if (current.updated_at !== expectedUpdatedAt) throw new Error('booking_request_stale');
  const now = new Date(Math.max(Date.now(), Date.parse(current.updated_at) + 1)).toISOString();
  const database = getDatabase();
  await database.batch([
    database
      .prepare(
        `UPDATE booking_requests
         SET status = ?, updated_by_actor_id = ?, updated_at = ?
         WHERE id = ? AND updated_at = ?`,
      )
      .bind(status, actor.id, now, id, expectedUpdatedAt),
    database
      .prepare(
        `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, metadata, created_at)
         SELECT ?, 'update', 'booking_request', id, ?, ?
         FROM booking_requests WHERE id = ? AND updated_at = ?`,
      )
      .bind(actor.id, JSON.stringify({ status }), now, id, now),
  ]);
  const updated = await getBookingRequest(id);
  if (!updated || updated.updated_at !== now) throw new Error('booking_request_stale');
  return { status: updated.status, updated_at: updated.updated_at };
}
