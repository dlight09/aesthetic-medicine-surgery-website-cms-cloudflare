import type { APIRoute } from 'astro';
import { requireCmsAuth } from '@/lib/cms/auth';
import { getCmsActor } from '@/lib/cms/actor';
import { getSupabaseAdmin } from '@/lib/cms/supabase';

export const POST: APIRoute = async (context) => {
  const auth = requireCmsAuth(context);
  if (auth) return auth;
  const body = await context.request.json().catch(() => null);
  if (!body || typeof body.id !== 'string' || !Number.isInteger(body.position) || body.position < 1) {
    return new Response('Invalid case position', { status: 400 });
  }
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  const { error } = await getSupabaseAdmin().rpc('reorder_avant_apres_case', {
    p_actor_id: actor.id, p_case_id: body.id, p_position: body.position,
  });
  if (error) return new Response('Unable to reorder case', { status: 409 });
  return new Response(null, { status: 204 });
};
