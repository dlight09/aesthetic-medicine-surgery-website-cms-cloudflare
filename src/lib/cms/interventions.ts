import { randomUUID } from 'node:crypto';
import type { InterventionCategoryKey } from '@/lib/interventions';
import type { SeoInterventionPageData } from '@/lib/interventions/seoPages';
import { applyDefinedUpdates, getDatabase, parseJson, queryAll, queryFirst } from './db';
import { interventionPublicPredicate } from './publication';
import type { InterventionContentBlock } from './interventionBlocks';
import type { InterventionTemplateKind } from './interventionSeoTemplate';
import { getCmsActor } from './actor';
import { normalizePublicDashes } from '@/lib/typography';

export type InterventionStatus = 'brouillon' | 'publie';

export type CmsIntervention = {
  id: string;
  slug: string;
  category: InterventionCategoryKey;
  title: string;
  description: string;
  body_md: string;
  content_blocks: InterventionContentBlock[] | null;
  order: number | null;
  status: InterventionStatus;
  seo_title: string | null;
  seo_description: string | null;
  template_kind: InterventionTemplateKind;
  hero_image_src: string | null;
  hero_image_alt: string | null;
  seo_page_data: SeoInterventionPageData | null;
  created_at: string;
  updated_at: string;
};

type StoredIntervention = Omit<CmsIntervention, 'content_blocks' | 'seo_page_data'> & {
  content_blocks: string | null;
  seo_page_data: string | null;
  [key: string]: unknown;
};

function fromStored(item: StoredIntervention): CmsIntervention {
  return {
    ...item,
    content_blocks: parseJson(item.content_blocks, null),
    seo_page_data: parseJson(item.seo_page_data, null),
  };
}

function isoAfter(value?: string) {
  const now = Date.now();
  const previous = value ? Date.parse(value) : 0;
  return new Date(Math.max(now, previous + 1)).toISOString();
}

function requiresClinicalReview(item: {
  slug: string;
  category: string;
  title: string;
  description: string;
  body_md: string;
  content_blocks: unknown;
  seo_page_data: unknown;
}) {
  return item.category === 'medecine-esthetique' && (
    ['injection-acide-hyaluronique', 'injection-toxine-botulique', 'skinbooster', 'mesotherapie'].includes(item.slug) ||
    JSON.stringify(item).toLowerCase().includes('injection')
  );
}

function assertCanPublish(role: string, status: InterventionStatus) {
  if (status === 'publie' && role !== 'admin' && role !== 'reviewer') {
    throw new Error('cms_publish_role_required');
  }
}

function statement(sql: string, ...values: (string | number | null)[]) {
  return getDatabase().prepare(sql).bind(...values);
}

export async function listCmsInterventions() {
  const rows = await queryAll<StoredIntervention>(
    'SELECT * FROM interventions ORDER BY updated_at DESC',
  );
  return rows.map(fromStored);
}

export async function getCmsInterventionBySlug(slug: string) {
  const row = await queryFirst<StoredIntervention>(
    'SELECT * FROM interventions WHERE slug = ?',
    slug,
  );
  return row ? fromStored(row) : null;
}

export async function listPublicInterventions(category?: InterventionCategoryKey) {
  const rows = await queryAll<StoredIntervention>(
    `SELECT * FROM interventions
     WHERE ${interventionPublicPredicate('interventions')}
       AND (? IS NULL OR category = ?)
     ORDER BY "order" ASC, updated_at DESC`,
    category ?? null,
    category ?? null,
  );
  return normalizePublicDashes(rows.map(fromStored));
}

export async function getPublicInterventionBySlug(params: {
  slug: string;
  category: InterventionCategoryKey;
  includeDraft?: boolean;
}) {
  const row = await queryFirst<StoredIntervention>(
    `SELECT * FROM interventions
     WHERE slug = ? AND category = ?
       AND (? = 1 OR (${interventionPublicPredicate('interventions')}))`,
    params.slug,
    params.category,
    params.includeDraft ? 1 : 0,
  );
  return normalizePublicDashes(row ? fromStored(row) : null);
}

export async function createIntervention(
  payload: Omit<CmsIntervention, 'id' | 'created_at' | 'updated_at'>,
) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  assertCanPublish(actor.role, payload.status);
  const id = randomUUID();
  const now = new Date().toISOString();
  const needsClinicalReview = requiresClinicalReview(payload);
  const reviewerName = payload.status === 'publie' ? actor.display_name : null;
  const statements = [
    statement(
      `INSERT INTO interventions (
        id, slug, category, title, description, body_md, content_blocks, "order", status,
        seo_title, seo_description, template_kind, hero_image_src, hero_image_alt, seo_page_data,
        reviewer_name, reviewed_at, reviewed_by_actor_id, clinical_safety_reviewed_at,
        clinical_safety_reviewed_by_actor_id, created_by_actor_id, updated_by_actor_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, payload.slug, payload.category, payload.title, payload.description, payload.body_md,
      payload.content_blocks === null ? null : JSON.stringify(payload.content_blocks),
      payload.order, payload.status, payload.seo_title, payload.seo_description, payload.template_kind,
      payload.hero_image_src, payload.hero_image_alt,
      payload.seo_page_data === null ? null : JSON.stringify(payload.seo_page_data),
      reviewerName, payload.status === 'publie' ? now : null,
      payload.status === 'publie' ? actor.id : null,
      payload.status === 'publie' && needsClinicalReview ? now : null,
      payload.status === 'publie' && needsClinicalReview ? actor.id : null,
      actor.id, actor.id, now, now,
    ),
    statement(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
       VALUES (?, ?, 'intervention', ?, ?, ?, ?)`,
      actor.id, payload.status === 'publie' ? 'publish' : 'create', id, payload.slug,
      JSON.stringify({ status: payload.status }), now,
    ),
  ];
  await getDatabase().batch(statements);
  const created = await getCmsInterventionBySlug(payload.slug);
  if (!created) throw new Error('Unable to load created intervention');
  return created;
}

export async function updateInterventionBySlug(
  slug: string,
  payload: Partial<Omit<CmsIntervention, 'id' | 'slug' | 'created_at' | 'updated_at'>>,
  expectedUpdatedAt: string,
) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  const current = await getCmsInterventionBySlug(slug);
  if (!current) throw new Error('cms_intervention_not_found');
  if (current.updated_at !== expectedUpdatedAt) throw new Error('cms_intervention_stale');
  const next = applyDefinedUpdates(current, payload);
  if (
    (current.status === 'publie' || next.status === 'publie') &&
    actor.role !== 'admin' &&
    actor.role !== 'reviewer'
  ) {
    throw new Error('cms_publish_role_required');
  }
  assertCanPublish(actor.role, next.status);
  const needsClinicalReview = requiresClinicalReview(next);
  const now = isoAfter(current.updated_at);
  const save = statement(
    `UPDATE interventions SET
      category = ?, title = ?, description = ?, body_md = ?, content_blocks = ?, "order" = ?, status = ?,
      seo_title = ?, seo_description = ?, template_kind = ?, hero_image_src = ?, hero_image_alt = ?, seo_page_data = ?,
      reviewer_name = ?, reviewed_at = ?, reviewed_by_actor_id = ?,
      clinical_safety_reviewed_at = ?, clinical_safety_reviewed_by_actor_id = ?,
      updated_by_actor_id = ?, updated_at = ?
     WHERE slug = ? AND updated_at = ?`,
    next.category, next.title, next.description, next.body_md,
    next.content_blocks === null ? null : JSON.stringify(next.content_blocks), next.order, next.status,
    next.seo_title, next.seo_description, next.template_kind, next.hero_image_src, next.hero_image_alt,
    next.seo_page_data === null ? null : JSON.stringify(next.seo_page_data),
    next.status === 'publie' ? actor.display_name : null,
    next.status === 'publie' ? now : null,
    next.status === 'publie' ? actor.id : null,
    next.status === 'publie' && needsClinicalReview ? now : null,
    next.status === 'publie' && needsClinicalReview ? actor.id : null,
    actor.id, now, slug, expectedUpdatedAt,
  );
  const audit = statement(
    `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
     SELECT ?, ?, 'intervention', id, slug, ?, ?
     FROM interventions WHERE slug = ? AND updated_at = ?`,
    actor.id, current.status !== 'publie' && next.status === 'publie' ? 'publish' : 'update',
    JSON.stringify({ status: next.status }), now, slug, now,
  );
  const snapshot = statement(
    `INSERT INTO content_revisions (content_type, record_id, slug, snapshot, actor_id, created_at)
     SELECT 'intervention', id, slug, ?, ?, ?
     FROM interventions WHERE slug = ? AND updated_at = ?`,
    JSON.stringify(current), actor.id, now, slug, expectedUpdatedAt,
  );
  await getDatabase().batch([snapshot, save, audit]);
  const updated = await getCmsInterventionBySlug(slug);
  if (!updated || updated.updated_at !== now) throw new Error('cms_intervention_stale');
  return updated;
}

export async function deleteInterventionBySlug(slug: string) {
  const actor = await getCmsActor(['admin', 'reviewer']);
  const current = await getCmsInterventionBySlug(slug);
  if (!current) return;
  const now = new Date().toISOString();
  await getDatabase().batch([
    statement(
      `INSERT INTO content_revisions (content_type, record_id, slug, snapshot, actor_id, created_at)
       SELECT 'intervention', id, slug, ?, ?, ? FROM interventions WHERE slug = ?`,
      JSON.stringify(current), actor.id, now, slug,
    ),
    statement(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
       SELECT ?, 'delete', 'intervention', id, slug, '{}', ? FROM interventions WHERE slug = ?`,
      actor.id, now, slug,
    ),
    statement('DELETE FROM interventions WHERE slug = ?', slug),
  ]);
}
