import { randomUUID } from 'node:crypto';
import { applyDefinedUpdates, getDatabase, parseJson, queryAll, queryFirst } from './db';
import { getCmsActor } from './actor';
import { blogPublicPredicate, interventionPublicPredicate } from './publication';
import { normalizePublicDashes } from '@/lib/typography';
import type { BlogBlock } from './blogBlocks';

export type BlogStatus = 'brouillon' | 'publie';

export type CmsBlogPost = {
  id: string;
  slug: string;
  title: string;
  description: string;
  status: BlogStatus;
  published_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  content_blocks: BlogBlock[];
  created_at: string;
  updated_at: string;
};

type StoredBlogPost = Omit<CmsBlogPost, 'content_blocks'> & {
  content_blocks: string;
  [key: string]: unknown;
};

function fromStored(item: StoredBlogPost): CmsBlogPost {
  return { ...item, content_blocks: parseJson(item.content_blocks, []) };
}

function statement(sql: string, ...values: (string | number | null)[]) {
  return getDatabase().prepare(sql).bind(...values);
}

function isoAfter(value?: string) {
  const previous = value ? Date.parse(value) : 0;
  return new Date(Math.max(Date.now(), previous + 1)).toISOString();
}

function assertCanPublish(role: string, status: BlogStatus) {
  if (status === 'publie' && role !== 'admin' && role !== 'reviewer') {
    throw new Error('cms_publish_role_required');
  }
}

function requiresClinicalReview(post: Pick<CmsBlogPost, 'title' | 'description' | 'content_blocks'>) {
  return `${post.title} ${post.description} ${JSON.stringify(post.content_blocks)}`
    .toLowerCase()
    .includes('injection');
}

export async function listCmsBlogPosts() {
  const rows = await queryAll<StoredBlogPost>(
    'SELECT * FROM blog_posts ORDER BY updated_at DESC',
  );
  return rows.map(fromStored);
}

export async function getCmsBlogPostBySlug(slug: string) {
  const row = await queryFirst<StoredBlogPost>('SELECT * FROM blog_posts WHERE slug = ?', slug);
  return row ? fromStored(row) : null;
}

export async function listPublicBlogPosts() {
  const rows = await queryAll<StoredBlogPost>(
    `SELECT * FROM blog_posts WHERE ${blogPublicPredicate('blog_posts')}
     ORDER BY published_at DESC, updated_at DESC`,
  );
  return normalizePublicDashes(rows.map(fromStored));
}

export async function listBlogPublicationStates() {
  return queryAll<{ slug: string; status: BlogStatus }>(
    `SELECT slug, status FROM blog_posts WHERE ${blogPublicPredicate('blog_posts')}`,
  );
}

export async function getPublicBlogPostBySlug(params: { slug: string; includeDraft?: boolean }) {
  const row = await queryFirst<StoredBlogPost>(
    `SELECT * FROM blog_posts WHERE slug = ? AND (? = 1 OR (${blogPublicPredicate('blog_posts')}))`,
    params.slug,
    params.includeDraft ? 1 : 0,
  );
  return normalizePublicDashes(row ? fromStored(row) : null);
}

export async function createBlogPost(
  payload: Omit<CmsBlogPost, 'id' | 'created_at' | 'updated_at'>,
  linkedInterventionSlugs: string[],
) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  assertCanPublish(actor.role, payload.status);
  const id = randomUUID();
  const now = new Date().toISOString();
  const needsClinicalReview = requiresClinicalReview(payload);
  const statements = [
    statement(
      `INSERT INTO blog_posts (
        id, slug, title, description, status, published_at, seo_title, seo_description, content_blocks,
        reviewer_name, reviewed_at, reviewed_by_actor_id, clinical_safety_reviewed_at,
        clinical_safety_reviewed_by_actor_id, created_by_actor_id, updated_by_actor_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id, payload.slug, payload.title, payload.description, payload.status, payload.published_at,
      payload.seo_title, payload.seo_description, JSON.stringify(payload.content_blocks),
      payload.status === 'publie' ? actor.display_name : null,
      payload.status === 'publie' ? now : null,
      payload.status === 'publie' ? actor.id : null,
      payload.status === 'publie' && needsClinicalReview ? now : null,
      payload.status === 'publie' && needsClinicalReview ? actor.id : null,
      actor.id, actor.id, now, now,
    ),
    ...linkedInterventionSlugs.map((slug, position) =>
      statement(
        `INSERT INTO blog_intervention_links (blog_slug, intervention_slug, position, context, created_at)
         VALUES (?, ?, ?, 'both', ?)`,
        payload.slug, slug, position, now,
      ),
    ),
    statement(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
       VALUES (?, ?, 'blog_post', ?, ?, ?, ?)`,
      actor.id, payload.status === 'publie' ? 'publish' : 'create', id, payload.slug,
      JSON.stringify({ status: payload.status }), now,
    ),
  ];
  await getDatabase().batch(statements);
  const created = await getCmsBlogPostBySlug(payload.slug);
  if (!created) throw new Error('Unable to load created blog post');
  return created;
}

export async function updateBlogPostBySlug(
  slug: string,
  payload: Partial<Omit<CmsBlogPost, 'id' | 'slug' | 'created_at' | 'updated_at'>>,
  expectedUpdatedAt: string,
  linkedInterventionSlugs: string[] | null,
) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  const current = await getCmsBlogPostBySlug(slug);
  if (!current) throw new Error('cms_blog_post_not_found');
  if (current.updated_at !== expectedUpdatedAt) throw new Error('cms_blog_post_stale');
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
  const update = statement(
    `UPDATE blog_posts SET
      title = ?, description = ?, status = ?, published_at = ?, seo_title = ?, seo_description = ?,
      content_blocks = ?, reviewer_name = ?, reviewed_at = ?, reviewed_by_actor_id = ?,
      clinical_safety_reviewed_at = ?, clinical_safety_reviewed_by_actor_id = ?,
      updated_by_actor_id = ?, updated_at = ?
     WHERE slug = ? AND updated_at = ?`,
    next.title, next.description, next.status, next.published_at, next.seo_title,
    next.seo_description, JSON.stringify(next.content_blocks),
    next.status === 'publie' ? actor.display_name : null,
    next.status === 'publie' ? now : null,
    next.status === 'publie' ? actor.id : null,
    next.status === 'publie' && needsClinicalReview ? now : null,
    next.status === 'publie' && needsClinicalReview ? actor.id : null,
    actor.id, now, slug, expectedUpdatedAt,
  );
  const revision = statement(
    `INSERT INTO content_revisions (content_type, record_id, slug, snapshot, actor_id, created_at)
     SELECT 'blog_post', id, slug, ?, ?, ? FROM blog_posts
     WHERE slug = ? AND updated_at = ?`,
    JSON.stringify(current), actor.id, now, slug, expectedUpdatedAt,
  );
  const audit = statement(
    `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
     SELECT ?, ?, 'blog_post', id, slug, ?, ? FROM blog_posts
     WHERE slug = ? AND updated_at = ?`,
    actor.id, current.status !== 'publie' && next.status === 'publie' ? 'publish' : 'update',
    JSON.stringify({ status: next.status }), now, slug, now,
  );
  const statements = [revision, update, audit];
  if (linkedInterventionSlugs !== null) {
    statements.push(
      statement(
        `DELETE FROM blog_intervention_links WHERE blog_slug = ?
         AND EXISTS (SELECT 1 FROM blog_posts WHERE slug = ? AND updated_at = ?)`,
        slug, slug, now,
      ),
      ...linkedInterventionSlugs.map((interventionSlug, position) =>
        statement(
          `INSERT INTO blog_intervention_links (blog_slug, intervention_slug, position, context, created_at)
           SELECT ?, ?, ?, 'both', ? FROM blog_posts WHERE slug = ? AND updated_at = ?`,
          slug, interventionSlug, position, now, slug, now,
        ),
      ),
    );
  }
  await getDatabase().batch(statements);
  const updated = await getCmsBlogPostBySlug(slug);
  if (!updated || updated.updated_at !== now) throw new Error('cms_blog_post_stale');
  return updated;
}

export async function deleteBlogPostBySlug(slug: string) {
  const actor = await getCmsActor(['admin', 'reviewer']);
  const current = await getCmsBlogPostBySlug(slug);
  if (!current) return;
  const now = new Date().toISOString();
  const linkedSlugs = await listLinkedInterventionSlugsForBlog(slug);
  await getDatabase().batch([
    statement(
      `INSERT INTO content_revisions (content_type, record_id, slug, snapshot, actor_id, created_at)
       SELECT 'blog_post', id, slug, ?, ?, ? FROM blog_posts WHERE slug = ?`,
      JSON.stringify({ ...current, linked_intervention_slugs: linkedSlugs }),
      actor.id, now, slug,
    ),
    statement(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, entity_key, metadata, created_at)
       SELECT ?, 'delete', 'blog_post', id, slug, '{}', ? FROM blog_posts WHERE slug = ?`,
      actor.id, now, slug,
    ),
    statement('DELETE FROM blog_posts WHERE slug = ?', slug),
  ]);
}

async function linkedSlugs(column: 'intervention_slug' | 'blog_slug', value: string) {
  const key = column === 'intervention_slug' ? 'blog_slug' : 'intervention_slug';
  const rows = await queryAll<Record<typeof key, string>>(
    `SELECT ${key} FROM blog_intervention_links WHERE ${column} = ? ORDER BY position ASC`,
    value,
  );
  return rows.map((row) => row[key]);
}

export async function listLinkedInterventionSlugsForBlog(blogSlug: string) {
  return linkedSlugs('blog_slug', blogSlug);
}

export async function listLinkedBlogSlugsForIntervention(interventionSlug: string) {
  return linkedSlugs('intervention_slug', interventionSlug);
}

export async function listPublicLinkedInterventionSlugsForBlog(blogSlug: string) {
  const rows = await queryAll<{ intervention_slug: string }>(
    `SELECT link.intervention_slug FROM blog_intervention_links link
     JOIN interventions intervention ON intervention.slug = link.intervention_slug
     WHERE link.blog_slug = ? AND ${blogPublicPredicate('post')}
       AND ${interventionPublicPredicate('intervention')}
     ORDER BY link.position`,
    blogSlug,
  );
  return rows.map((row) => row.intervention_slug);
}

export async function listPublicLinkedBlogSlugsForIntervention(interventionSlug: string) {
  const rows = await queryAll<{ blog_slug: string }>(
    `SELECT link.blog_slug FROM blog_intervention_links link
     JOIN blog_posts post ON post.slug = link.blog_slug
     JOIN interventions intervention ON intervention.slug = link.intervention_slug
     WHERE link.intervention_slug = ? AND ${blogPublicPredicate('post')}
       AND ${interventionPublicPredicate('intervention')}
     ORDER BY link.position`,
    interventionSlug,
  );
  return rows.map((row) => row.blog_slug);
}
