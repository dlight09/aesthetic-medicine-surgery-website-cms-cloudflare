import { env } from 'cloudflare:workers';
import { queryFirst } from './db';

const actorRoles = ['admin', 'editor', 'reviewer', 'intake'] as const;

export type CmsActorRole = (typeof actorRoles)[number];

export type CmsActor = {
  id: string;
  display_name: string;
  role: CmsActorRole;
};

export async function getCmsActor(requiredRoles?: CmsActorRole[]): Promise<CmsActor> {
  const actorId = env.CMS_ACTOR_ID?.trim();
  if (!actorId) throw new Error('CMS_ACTOR_ID is required for CMS writes');

  const actor = await queryFirst<CmsActor>(
    'SELECT id, display_name, role FROM cms_actors WHERE id = ? AND active = 1',
    actorId,
  );
  if (!actor || !actorRoles.includes(actor.role)) {
    throw new Error('CMS_ACTOR_ID must identify an active CMS actor');
  }

  if (requiredRoles?.length && !requiredRoles.includes(actor.role)) {
    throw new Error('The configured CMS actor cannot perform this action');
  }
  return actor;
}
