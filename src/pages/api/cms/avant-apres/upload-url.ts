import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { requireCmsAuth } from '@/lib/cms/auth';
import { getDatabase, getMediaBucket } from '@/lib/cms/db';

const imageTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export const POST: APIRoute = async (context) => {
  const auth = requireCmsAuth(context);
  if (auth) return auth;

  const form = await context.request.formData();
  const file = form.get('file');
  const kind = form.get('kind');
  if (
    !(file instanceof File) ||
    !imageTypes.has(file.type) ||
    file.size <= 0 ||
    file.size > 10 * 1024 * 1024 ||
    !['before', 'after', 'comparison'].includes(String(kind))
  ) {
    return new Response('Invalid image file', { status: 400 });
  }

  const key = `cases/${randomUUID()}/${kind}.${imageTypes.get(file.type)}`;
  const id = randomUUID();
  const now = new Date().toISOString();
  const bucket = getMediaBucket();
  await bucket.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type, contentDisposition: 'inline' },
  });
  try {
    await getDatabase()
      .prepare(
        `INSERT INTO avant_apres_media_assets
         (id, bucket, path, content_type, original_filename, byte_size, status, created_at)
         VALUES (?, 'MEDIA', ?, ?, ?, ?, 'pending', ?)`,
      )
      .bind(id, key, file.type, file.name, file.size, now)
      .run();
  } catch (error) {
    await bucket.delete(key);
    throw error;
  }

  return Response.json({ path: key, assetId: id, publicUrl: `/media/${key}` });
};
