import type { APIRoute } from 'astro';
import { requireCmsAuth } from '@/lib/cms/auth';
import { reorderAvantApresCase } from '@/lib/cms/avantApres';

export const POST: APIRoute = async (context) => {
  const auth = requireCmsAuth(context);
  if (auth) return auth;
  const body: unknown = await context.request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return new Response('Invalid case position', { status: 400 });
  }
  const id = 'id' in body && typeof body.id === 'string' ? body.id : '';
  const position = 'position' in body && typeof body.position === 'number' ? body.position : NaN;
  if (!id || !Number.isInteger(position) || position < 1) {
    return new Response('Invalid case position', { status: 400 });
  }
  try {
    await reorderAvantApresCase(id, position);
  } catch (error) {
    if (error instanceof Error && ['invalid_case_position', 'cms_publish_role_required'].includes(error.message)) {
      return new Response('Unable to reorder case', { status: 409 });
    }
    throw error;
  }
  return new Response(null, { status: 204 });
};
