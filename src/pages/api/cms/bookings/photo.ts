import type { APIRoute } from 'astro';
import { requireCmsAuth } from '@/lib/cms/auth';
import { getBookingRequest } from '@/lib/cms/bookings';
import { getMediaBucket } from '@/lib/cms/db';

export const GET: APIRoute = async (context) => {
  const auth = requireCmsAuth(context);
  if (auth) return auth;

  const bookingId = context.url.searchParams.get('bookingId') ?? '';
  const path = context.url.searchParams.get('path') ?? '';
  const booking = await getBookingRequest(bookingId);
  if (!booking || !booking.photo_paths.includes(path) || !path.startsWith(`requests/${bookingId}/`)) {
    return new Response('Not found', { status: 404 });
  }

  const object = await getMediaBucket().get(path);
  if (!object) return new Response('Not found', { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('cache-control', 'private, no-store');
  headers.set('x-content-type-options', 'nosniff');
  headers.set('content-disposition', 'inline');
  return new Response(object.body, { headers });
};
