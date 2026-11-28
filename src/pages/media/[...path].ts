import type { APIRoute } from 'astro';
import { isCmsAuthed } from '@/lib/cms/auth';
import { getMediaBucket, queryFirst } from '@/lib/cms/db';

export const GET: APIRoute = async (context) => {
  const path = context.params.path;
  if (!path || !(path.startsWith('cms/') || path.startsWith('cases/'))) {
    return new Response('Not found', { status: 404 });
  }

  const casePhoto = path.startsWith('cases/');
  if (casePhoto && !isCmsAuthed(context)) {
    const publishedCase = await queryFirst(
      `SELECT 1 FROM avant_apres_cases AS c
       WHERE c.status = 'publie' AND c.consent = 1
         AND (c.before_path = ?1 OR c.after_path = ?1 OR EXISTS (
           SELECT 1 FROM avant_apres_case_media_sets AS m
           WHERE m.case_id = c.id AND (m.before_path = ?1 OR m.after_path = ?1)
         ))
       LIMIT 1`,
      path,
    );
    if (!publishedCase) {
      return new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });
    }
  }

  const object = await getMediaBucket().get(path);
  if (!object) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('cache-control', casePhoto ? 'private, no-store' : 'public, max-age=3600, stale-while-revalidate=86400');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(object.body, { headers });
};
