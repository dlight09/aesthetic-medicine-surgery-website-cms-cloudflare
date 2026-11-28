import type { APIRoute } from 'astro';
import { randomUUID } from 'node:crypto';
import { requireCmsAuth } from '@/lib/cms/auth';
import { getMediaBucket } from '@/lib/cms/db';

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
  const purpose = form.get('purpose') === 'blog' ? 'blog' : 'interventions';
  if (!(file instanceof File) || !imageTypes.has(file.type) || file.size <= 0 || file.size > 10 * 1024 * 1024) {
    return new Response('Invalid image file', { status: 400 });
  }

  const key = `cms/${purpose}/${randomUUID()}.${imageTypes.get(file.type)}`;
  await getMediaBucket().put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type, contentDisposition: 'inline' },
  });
  return Response.json({ path: key, publicUrl: `/media/${key}` });
};
