import { randomUUID } from 'node:crypto';
import { normalizePublicDashes } from '@/lib/typography';
import { getDatabase, queryAll, queryFirst, toBoolean } from './db';
import { getCmsActor } from './actor';

export type AvantApresStatus = 'brouillon' | 'publie';

export type AvantApresPatientContext = {
  case_id: string;
  patient_sex: string | null;
  patient_age: number | null;
  weight_kg: number | null;
  smoking_status: 'smoker' | 'non_smoker' | 'former' | 'unknown' | null;
  pregnancies_count: number | null;
  post_bariatric: boolean | null;
  revision_case: boolean | null;
  prior_surgery: boolean | null;
  history_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type AvantApresCaseProcedure = {
  id: string;
  case_id: string;
  procedure_order: number;
  procedure_family_key: string | null;
  intervention_category: string | null;
  intervention_slug: string | null;
  label: string;
  technique_notes: string | null;
  is_primary: boolean;
  created_at: string;
  updated_at: string;
};

export type AvantApresCaseMediaSet = {
  id: string;
  case_id: string;
  set_order: number;
  label: string | null;
  view_key: string | null;
  result_delay_value: number | null;
  result_delay_unit: 'days' | 'weeks' | 'months' | 'years' | null;
  result_delay_label: string | null;
  media_mode: 'pair' | 'comparison';
  before_path: string;
  after_path: string;
  is_cover: boolean;
  public_note: string | null;
  created_at: string;
  updated_at: string;
};

export type AvantApresCaseMediaSetView = AvantApresCaseMediaSet & {
  beforeUrl: string;
  afterUrl: string;
};

export type AvantApresCase = {
  id: string;
  title: string;
  description: string | null;
  intervention_category: string | null;
  intervention_slug: string | null;
  case_number: number | null;
  status: AvantApresStatus;
  consent: boolean;
  consent_date: string | null;
  internal_ref: string | null;
  before_path: string;
  after_path: string;
  family_key: string | null;
  summary: string | null;
  clinical_context: string | null;
  result_overview: string | null;
  featured: boolean;
  created_at: string;
  updated_at: string;
};

export type AvantApresCaseView = AvantApresCase & {
  beforeUrl: string;
  afterUrl: string;
  patient_context: AvantApresPatientContext | null;
  procedures: AvantApresCaseProcedure[];
  media_sets: AvantApresCaseMediaSetView[];
  tags: string[];
};

type CaseInput = Omit<AvantApresCase, 'id' | 'created_at' | 'updated_at'>;
type CreateOrUpdatePayload = Partial<CaseInput> & {
  replace_cover?: boolean;
  patient_context?: Partial<Omit<AvantApresPatientContext, 'case_id' | 'created_at' | 'updated_at'>> | null;
  procedures?: Array<Partial<Omit<AvantApresCaseProcedure, 'id' | 'case_id' | 'created_at' | 'updated_at'>> & { label: string }>;
  media_sets?: Array<Partial<Omit<AvantApresCaseMediaSet, 'id' | 'case_id' | 'created_at' | 'updated_at'>> & { before_path: string; after_path: string }>;
  tags?: string[];
};

type Relations = {
  patientContextByCase: Map<string, AvantApresPatientContext>;
  proceduresByCase: Map<string, AvantApresCaseProcedure[]>;
  mediaSetsByCase: Map<string, AvantApresCaseMediaSet[]>;
  tagsByCase: Map<string, string[]>;
};

function mediaUrl(path: string) {
  return path.startsWith('http') ? path : `/media/${path}`;
}

function isoAfter(value?: string) {
  const previous = value ? Date.parse(value) : 0;
  return new Date(Math.max(Date.now(), previous + 1)).toISOString();
}

function statement(sql: string, ...values: (string | number | null)[]) {
  return getDatabase().prepare(sql).bind(...values);
}

function asCase(item: Record<string, unknown>): AvantApresCase {
  return {
    id: String(item.id),
    title: String(item.title ?? ''),
    description: typeof item.description === 'string' ? item.description : null,
    intervention_category: typeof item.intervention_category === 'string' ? item.intervention_category : null,
    intervention_slug: typeof item.intervention_slug === 'string' ? item.intervention_slug : null,
    case_number: typeof item.case_number === 'number' ? item.case_number : null,
    status: item.status === 'publie' ? 'publie' : 'brouillon',
    consent: toBoolean(item.consent),
    consent_date: typeof item.consent_date === 'string' ? item.consent_date : null,
    internal_ref: typeof item.internal_ref === 'string' ? item.internal_ref : null,
    before_path: typeof item.before_path === 'string' ? item.before_path : '',
    after_path: typeof item.after_path === 'string' ? item.after_path : '',
    family_key: typeof item.family_key === 'string' ? item.family_key : null,
    summary: typeof item.summary === 'string' ? item.summary : null,
    clinical_context: typeof item.clinical_context === 'string' ? item.clinical_context : null,
    result_overview: typeof item.result_overview === 'string' ? item.result_overview : null,
    featured: toBoolean(item.featured),
    created_at: String(item.created_at ?? ''),
    updated_at: String(item.updated_at ?? ''),
  };
}

function normalizeMediaSets(payload: CreateOrUpdatePayload['media_sets']) {
  const items = (payload ?? [])
    .map((item, index) => ({
      set_order: typeof item.set_order === 'number' ? item.set_order : index + 1,
      label: typeof item.label === 'string' ? item.label : null,
      view_key: item.media_mode === 'comparison' ? 'comparison' : typeof item.view_key === 'string' ? item.view_key : null,
      result_delay_value: typeof item.result_delay_value === 'number' ? item.result_delay_value : null,
      result_delay_unit: ['days', 'weeks', 'months', 'years'].includes(String(item.result_delay_unit))
        ? item.result_delay_unit!
        : null,
      result_delay_label: typeof item.result_delay_label === 'string' ? item.result_delay_label : null,
      before_path: String(item.before_path ?? '').trim(),
      after_path: String(item.after_path ?? '').trim(),
      is_cover: Boolean(item.is_cover),
      public_note: typeof item.public_note === 'string' ? item.public_note : null,
    }))
    .filter((item) => item.before_path && item.after_path);
  if (!items.length) return [];
  if (!items.some((item) => item.is_cover)) items[0].is_cover = true;
  return items;
}

function asMediaSet(item: Record<string, unknown>): AvantApresCaseMediaSet {
  return {
    ...(item as unknown as Omit<AvantApresCaseMediaSet, 'media_mode'>),
    is_cover: toBoolean(item.is_cover),
    media_mode: item.view_key === 'comparison' ? 'comparison' : 'pair',
  };
}

function normalizeProcedures(payload: CreateOrUpdatePayload['procedures']) {
  const items = (payload ?? [])
    .map((item, index) => ({
      procedure_order: typeof item.procedure_order === 'number' ? item.procedure_order : index + 1,
      procedure_family_key: typeof item.procedure_family_key === 'string' ? item.procedure_family_key : null,
      intervention_category: typeof item.intervention_category === 'string' ? item.intervention_category : null,
      intervention_slug: typeof item.intervention_slug === 'string' ? item.intervention_slug : null,
      label: String(item.label ?? '').trim(),
      technique_notes: typeof item.technique_notes === 'string' ? item.technique_notes : null,
      is_primary: Boolean(item.is_primary),
    }))
    .filter((item) => item.label);
  if (items.length && !items.some((item) => item.is_primary)) items[0].is_primary = true;
  return items;
}

async function loadRelations(caseIds: string[]): Promise<Relations> {
  if (!caseIds.length) {
    return {
      patientContextByCase: new Map(),
      proceduresByCase: new Map(),
      mediaSetsByCase: new Map(),
      tagsByCase: new Map(),
    };
  }
  const marks = caseIds.map(() => '?').join(', ');
  const [patientRows, procedureRows, mediaRows, tagRows] = await Promise.all([
    queryAll<AvantApresPatientContext>(
      `SELECT * FROM avant_apres_case_patient_context WHERE case_id IN (${marks})`,
      ...caseIds,
    ),
    queryAll<AvantApresCaseProcedure>(
      `SELECT * FROM avant_apres_case_procedures WHERE case_id IN (${marks}) ORDER BY procedure_order`,
      ...caseIds,
    ),
    queryAll<Record<string, unknown>>(
      `SELECT * FROM avant_apres_case_media_sets WHERE case_id IN (${marks}) ORDER BY set_order`,
      ...caseIds,
    ),
    queryAll<{ case_id: string; tag_key: string }>(
      `SELECT case_id, tag_key FROM avant_apres_case_tags WHERE case_id IN (${marks})`,
      ...caseIds,
    ),
  ]);
  const relations: Relations = {
    patientContextByCase: new Map(),
    proceduresByCase: new Map(),
    mediaSetsByCase: new Map(),
    tagsByCase: new Map(),
  };
  for (const row of patientRows) {
    relations.patientContextByCase.set(row.case_id, {
      ...row,
      post_bariatric: row.post_bariatric === null ? null : toBoolean(row.post_bariatric),
      revision_case: row.revision_case === null ? null : toBoolean(row.revision_case),
      prior_surgery: row.prior_surgery === null ? null : toBoolean(row.prior_surgery),
    });
  }
  for (const row of procedureRows) {
    const list = relations.proceduresByCase.get(row.case_id) ?? [];
    list.push({ ...row, is_primary: toBoolean(row.is_primary) });
    relations.proceduresByCase.set(row.case_id, list);
  }
  for (const row of mediaRows) {
    const list = relations.mediaSetsByCase.get(String(row.case_id)) ?? [];
    list.push(asMediaSet(row));
    relations.mediaSetsByCase.set(String(row.case_id), list);
  }
  for (const row of tagRows) {
    const list = relations.tagsByCase.get(row.case_id) ?? [];
    list.push(row.tag_key);
    relations.tagsByCase.set(row.case_id, list);
  }
  return relations;
}

function withUrls(item: AvantApresCaseMediaSet): AvantApresCaseMediaSetView {
  return { ...item, beforeUrl: mediaUrl(item.before_path), afterUrl: mediaUrl(item.after_path) };
}

function buildCaseView(item: AvantApresCase, relations: Relations): AvantApresCaseView {
  const mediaSets = relations.mediaSetsByCase.get(item.id) ?? [];
  const cover = mediaSets.find((set) => set.is_cover) ?? mediaSets[0];
  const beforePath = cover?.before_path ?? item.before_path;
  const afterPath = cover?.after_path ?? item.after_path;
  return {
    ...item,
    beforeUrl: beforePath ? mediaUrl(beforePath) : '',
    afterUrl: afterPath ? mediaUrl(afterPath) : '',
    patient_context: relations.patientContextByCase.get(item.id) ?? null,
    procedures: relations.proceduresByCase.get(item.id) ?? [],
    media_sets: mediaSets.map(withUrls),
    tags: relations.tagsByCase.get(item.id) ?? [],
  };
}

async function loadGalleryRelations(caseIds: string[]) {
  if (!caseIds.length) return { patientContextByCase: new Map<string, AvantApresPatientContext>(), coverMediaByCase: new Map<string, AvantApresCaseMediaSet>() };
  const marks = caseIds.map(() => '?').join(', ');
  const [patientRows, coverRows] = await Promise.all([
    queryAll<AvantApresPatientContext>(
      `SELECT * FROM avant_apres_case_patient_context WHERE case_id IN (${marks})`,
      ...caseIds,
    ),
    queryAll<Record<string, unknown>>(
      `SELECT * FROM avant_apres_case_media_sets WHERE case_id IN (${marks}) AND is_cover = 1 ORDER BY set_order`,
      ...caseIds,
    ),
  ]);
  const patientContextByCase = new Map<string, AvantApresPatientContext>();
  const coverMediaByCase = new Map<string, AvantApresCaseMediaSet>();
  for (const row of patientRows) patientContextByCase.set(row.case_id, row);
  for (const row of coverRows) {
    const media = asMediaSet(row);
    if (!coverMediaByCase.has(media.case_id)) coverMediaByCase.set(media.case_id, media);
  }
  return { patientContextByCase, coverMediaByCase };
}

function buildGalleryCaseView(
  item: AvantApresCase,
  relations: Awaited<ReturnType<typeof loadGalleryRelations>>,
): AvantApresCaseView {
  const cover = relations.coverMediaByCase.get(item.id);
  const beforePath = cover?.before_path ?? item.before_path;
  const afterPath = cover?.after_path ?? item.after_path;
  const beforeUrl = beforePath ? mediaUrl(beforePath) : '';
  const afterUrl = afterPath === beforePath ? beforeUrl : afterPath ? mediaUrl(afterPath) : '';
  return {
    ...item,
    beforeUrl,
    afterUrl,
    patient_context: relations.patientContextByCase.get(item.id) ?? null,
    procedures: [],
    media_sets: cover ? [{ ...withUrls(cover), beforeUrl, afterUrl }] : [],
    tags: [],
  };
}

async function getCaseRows(sql: string, ...params: (string | number | null)[]) {
  const rows = await queryAll<Record<string, unknown>>(sql, ...params);
  return rows.map(asCase);
}

export async function listCmsAvantApresCases() {
  const cases = await getCaseRows('SELECT * FROM avant_apres_cases ORDER BY updated_at DESC');
  const relations = await loadRelations(cases.map((item) => item.id));
  return cases.map((item) => buildCaseView(item, relations));
}

export async function getCmsAvantApresCase(id: string) {
  const row = await queryFirst<Record<string, unknown>>(
    'SELECT * FROM avant_apres_cases WHERE id = ?',
    id,
  );
  if (!row) return null;
  const item = asCase(row);
  return buildCaseView(item, await loadRelations([id]));
}

export type PublicAvantApresCasesPageOptions = {
  interventionCategory?: string | null;
  interventionSlug?: string | null;
  offset?: number;
  limit?: number;
};

export async function listPublicAvantApresCasesPage({
  interventionCategory,
  interventionSlug,
  offset = 0,
  limit,
}: PublicAvantApresCasesPageOptions = {}) {
  try {
    const filters = [`status = 'publie'`];
    const params: (string | number)[] = [];
    if (interventionCategory) {
      filters.push('intervention_category = ?');
      params.push(interventionCategory);
    }
    if (interventionSlug) {
      filters.push('intervention_slug = ?');
      params.push(interventionSlug);
    }
    const where = filters.join(' AND ');
    const count = await queryFirst<{ total: number }>(
      `SELECT count(*) AS total FROM avant_apres_cases WHERE ${where}`,
      ...params,
    );
    const order = interventionCategory || interventionSlug
      ? 'case_number ASC'
      : 'updated_at DESC';
    const paging = typeof limit === 'number' ? ' LIMIT ? OFFSET ?' : '';
    const rows = await queryAll<Record<string, unknown>>(
      `SELECT * FROM avant_apres_cases WHERE ${where} ORDER BY ${order}${paging}`,
      ...params,
      ...(typeof limit === 'number' ? [limit, offset] : []),
    );
    const cases = rows.map(asCase);
    const relations = await loadGalleryRelations(cases.map((item) => item.id));
    return {
      items: normalizePublicDashes(cases.map((item) => buildGalleryCaseView(item, relations))),
      total: count?.total ?? 0,
    };
  } catch {
    return { items: [], total: 0 };
  }
}

export async function listPublicAvantApresCases(options?: PublicAvantApresCasesPageOptions) {
  return (await listPublicAvantApresCasesPage(options)).items;
}

export async function listPublicAvantApresCaseReferences() {
  try {
    return await queryAll<{
      intervention_category: string | null;
      intervention_slug: string | null;
      case_number: number | null;
    }>(
      `SELECT intervention_category, intervention_slug, case_number
       FROM avant_apres_cases WHERE status = 'publie'`,
    );
  } catch {
    return [];
  }
}

export async function getPublicAvantApresCase(id: string) {
  try {
    const row = await queryFirst<Record<string, unknown>>(
      `SELECT * FROM avant_apres_cases WHERE id = ? AND status = 'publie'`,
      id,
    );
    if (!row) return null;
    const item = asCase(row);
    return normalizePublicDashes(buildCaseView(item, await loadRelations([id])));
  } catch {
    return null;
  }
}

export async function createAvantApresCase(payload: CreateOrUpdatePayload) {
  const created = await saveAvantApresCase(null, payload);
  if (!created) throw new Error('Unable to load created case');
  return created;
}

export async function updateAvantApresCase(id: string, payload: CreateOrUpdatePayload) {
  const current = await getCmsAvantApresCase(id);
  if (!current) throw new Error('Case not found');
  const updated = await saveAvantApresCase(current, payload);
  if (!updated) throw new Error('Unable to load updated case');
  return updated;
}

function buildRpcPayload(payload: CreateOrUpdatePayload, current?: AvantApresCaseView) {
  const sourceMediaSets = payload.media_sets !== undefined ? payload.media_sets : current?.media_sets;
  let mediaSets = normalizeMediaSets(
    sourceMediaSets as CreateOrUpdatePayload['media_sets'],
  );
  if (current && payload.replace_cover && payload.media_sets) {
    const replacement = normalizeMediaSets(payload.media_sets)[0];
    if (!replacement) throw new Error('A replacement cover is required');
    const currentSets = normalizeMediaSets(current.media_sets as CreateOrUpdatePayload['media_sets']);
    const coverIndex = currentSets.findIndex((item) => item.is_cover);
    if (coverIndex >= 0) currentSets[coverIndex] = { ...replacement, is_cover: true };
    else currentSets.unshift({ ...replacement, is_cover: true });
    mediaSets = currentSets;
  }
  const cover = mediaSets.find((item) => item.is_cover) ?? mediaSets[0];
  return {
    title: String(payload.title !== undefined ? payload.title : current?.title ?? '').trim(),
    description: payload.description !== undefined ? payload.description : current?.description ?? null,
    intervention_category: payload.intervention_category !== undefined
      ? payload.intervention_category : current?.intervention_category ?? null,
    intervention_slug: payload.intervention_slug !== undefined
      ? payload.intervention_slug : current?.intervention_slug ?? null,
    status: (payload.status !== undefined ? payload.status : current?.status) === 'publie' ? 'publie' as const : 'brouillon' as const,
    consent: Boolean(payload.consent !== undefined ? payload.consent : current?.consent),
    consent_date: payload.consent_date !== undefined ? payload.consent_date : current?.consent_date ?? null,
    internal_ref: payload.internal_ref !== undefined ? payload.internal_ref : current?.internal_ref ?? null,
    before_path: (payload.before_path !== undefined ? payload.before_path : current?.before_path) || cover?.before_path || '',
    after_path: (payload.after_path !== undefined ? payload.after_path : current?.after_path) || cover?.after_path || '',
    family_key: payload.family_key !== undefined ? payload.family_key : current?.family_key ?? null,
    summary: payload.summary !== undefined ? payload.summary : current?.summary ?? null,
    clinical_context: payload.clinical_context !== undefined ? payload.clinical_context : current?.clinical_context ?? null,
    result_overview: payload.result_overview !== undefined ? payload.result_overview : current?.result_overview ?? null,
    featured: Boolean(payload.featured !== undefined ? payload.featured : current?.featured),
    patient_context: payload.patient_context !== undefined ? payload.patient_context : current?.patient_context ?? null,
    procedures: normalizeProcedures(
      payload.procedures !== undefined ? payload.procedures : current?.procedures,
    ),
    media_sets: mediaSets,
    tags: Array.from(new Set((payload.tags !== undefined ? payload.tags : current?.tags ?? []).map((tag) => String(tag).trim()).filter(Boolean))),
  };
}

async function registerMissingLegacyAssets(caseId: string, paths: string[]) {
  const now = new Date().toISOString();
  for (const path of paths) {
    const existing = await queryFirst<{ id: string }>(
      `SELECT id FROM avant_apres_media_assets WHERE bucket = 'MEDIA' AND path = ?`,
      path,
    );
    if (existing) continue;
    await getDatabase()
      .prepare(
        `INSERT INTO avant_apres_media_assets
         (id, bucket, path, owner_case_id, status, created_at, attached_at)
         VALUES (?, 'MEDIA', ?, ?, 'attached', ?, ?)`,
      )
      .bind(randomUUID(), path, caseId, now, now)
      .run();
  }
}

async function saveAvantApresCase(current: AvantApresCaseView | null, payload: CreateOrUpdatePayload) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  const item = buildRpcPayload(payload, current ?? undefined);
  if (
    current?.status === 'publie' &&
    actor.role !== 'admin' &&
    actor.role !== 'reviewer'
  ) {
    throw new Error('cms_publish_role_required');
  }
  if (item.status === 'publie' && actor.role !== 'admin' && actor.role !== 'reviewer') {
    throw new Error('cms_publish_role_required');
  }
  if (!item.title) throw new Error('avant_apres_title_required');
  if (!item.intervention_category || !item.intervention_slug) throw new Error('avant_apres_primary_intervention_required');
  if (item.status === 'publie' && (!item.before_path || !item.after_path)) {
    throw new Error('avant_apres_complete_media_required');
  }
  const intervention = await queryFirst<{ id: string }>(
    'SELECT id FROM interventions WHERE category = ? AND slug = ?',
    item.intervention_category,
    item.intervention_slug,
  );
  if (!intervention) throw new Error('avant_apres_primary_intervention_not_found');

  const id = current?.id ?? randomUUID();
  const now = isoAfter(current?.updated_at);
  const previousSets = current?.media_sets ?? [];
  const paths = Array.from(new Set([
    item.before_path,
    item.after_path,
    ...item.media_sets.flatMap((set) => [set.before_path, set.after_path]),
  ].filter(Boolean)));
  if (current) await registerMissingLegacyAssets(id, paths);
  const assetRows = paths.length
    ? await queryAll<{ id: string; path: string; owner_case_id: string | null; is_legacy_shared: number; status: string }>(
        `SELECT id, path, owner_case_id, is_legacy_shared, status
         FROM avant_apres_media_assets WHERE bucket = 'MEDIA' AND path IN (${paths.map(() => '?').join(', ')})`,
        ...paths,
      )
    : [];
  const assetByPath = new Map(assetRows.map((asset) => [asset.path, asset]));
  for (const path of paths) {
    const asset = assetByPath.get(path);
    if (!asset || asset.status === 'deleting') throw new Error('avant_apres_media_asset_not_registered');
    if (asset.owner_case_id && asset.owner_case_id !== id && !toBoolean(asset.is_legacy_shared)) {
      throw new Error('avant_apres_asset_owned_by_another_case');
    }
  }
  if (item.status === 'publie' && !item.media_sets.some((set) => set.is_cover)) {
    throw new Error('avant_apres_cover_media_required');
  }

  const categoryChanged = current?.intervention_category !== item.intervention_category ||
    current?.intervention_slug !== item.intervention_slug;
  const numberRow = current && !categoryChanged
    ? { next: current.case_number }
    : await queryFirst<{ next: number }>(
        `SELECT coalesce(max(case_number), 0) + 1 AS next
         FROM avant_apres_cases WHERE intervention_category = ? AND intervention_slug = ? AND id <> ?`,
        item.intervention_category,
        item.intervention_slug,
        id,
      );
  const caseNumber = numberRow?.next ?? 1;
  const db = getDatabase();
  const statements = current
    ? [
        statement(
          `UPDATE avant_apres_cases SET
           title = ?, description = ?, intervention_category = ?, intervention_slug = ?, case_number = ?,
           status = ?, consent = ?, consent_date = ?, internal_ref = ?, before_path = ?, after_path = ?,
           before_asset_id = ?, after_asset_id = ?, family_key = ?, summary = ?, clinical_context = ?,
           result_overview = ?, featured = ?, updated_by_actor_id = ?, updated_at = ?
           WHERE id = ? AND updated_at = ?`,
          item.title, item.description, item.intervention_category, item.intervention_slug, caseNumber,
          item.status, item.consent ? 1 : 0, item.consent_date, item.internal_ref, item.before_path,
          item.after_path, assetByPath.get(item.before_path)?.id ?? null,
          assetByPath.get(item.after_path)?.id ?? null, item.family_key, item.summary,
          item.clinical_context, item.result_overview, item.featured ? 1 : 0, actor.id, now,
          id, current.updated_at,
        ),
      ]
    : [
        statement(
          `INSERT INTO avant_apres_cases (
           id, title, description, intervention_category, intervention_slug, case_number, status, consent,
           consent_date, internal_ref, before_path, after_path, before_asset_id, after_asset_id, family_key,
           summary, clinical_context, result_overview, featured, created_by_actor_id, updated_by_actor_id,
           created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          id, item.title, item.description, item.intervention_category, item.intervention_slug,
          caseNumber, item.status, item.consent ? 1 : 0, item.consent_date, item.internal_ref,
          item.before_path, item.after_path, assetByPath.get(item.before_path)?.id ?? null,
          assetByPath.get(item.after_path)?.id ?? null, item.family_key, item.summary,
          item.clinical_context, item.result_overview, item.featured ? 1 : 0, actor.id, actor.id, now, now,
        ),
      ];

  const gate = current
    ? 'EXISTS (SELECT 1 FROM avant_apres_cases WHERE id = ? AND updated_at = ?)'
    : 'EXISTS (SELECT 1 FROM avant_apres_cases WHERE id = ?)';
  const gateValues = current ? [id, now] as const : [id] as const;
  statements.push(
    statement(
      `DELETE FROM avant_apres_case_interventions WHERE case_id = ? AND ${gate}`,
      id, ...gateValues,
    ),
    statement(
      `INSERT INTO avant_apres_case_interventions
       (case_id, intervention_id, association_order, is_primary, created_at)
       SELECT ?, ?, 1, 1, ? WHERE ${gate}`,
      id, intervention.id, now, ...gateValues,
    ),
    statement(
      `DELETE FROM avant_apres_case_patient_context WHERE case_id = ? AND ${gate}`,
      id, ...gateValues,
    ),
    statement(
      `DELETE FROM avant_apres_case_procedures WHERE case_id = ? AND ${gate}`,
      id, ...gateValues,
    ),
    statement(
      `DELETE FROM avant_apres_case_media_sets WHERE case_id = ? AND ${gate}`,
      id, ...gateValues,
    ),
    statement(
      `DELETE FROM avant_apres_case_tags WHERE case_id = ? AND ${gate}`,
      id, ...gateValues,
    ),
  );
  if (item.patient_context && typeof item.patient_context === 'object') {
    const patient = item.patient_context;
    statements.push(statement(
      `INSERT INTO avant_apres_case_patient_context
       (case_id, patient_sex, patient_age, weight_kg, smoking_status, pregnancies_count,
        post_bariatric, revision_case, prior_surgery, history_notes, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${gate}`,
      id, patient.patient_sex ?? null, patient.patient_age ?? null, patient.weight_kg ?? null,
      patient.smoking_status ?? null, patient.pregnancies_count ?? null,
      patient.post_bariatric === null || patient.post_bariatric === undefined ? null : patient.post_bariatric ? 1 : 0,
      patient.revision_case === null || patient.revision_case === undefined ? null : patient.revision_case ? 1 : 0,
      patient.prior_surgery === null || patient.prior_surgery === undefined ? null : patient.prior_surgery ? 1 : 0,
      patient.history_notes ?? null, now, now, ...gateValues,
    ));
  }
  for (const procedure of item.procedures) {
    statements.push(statement(
      `INSERT INTO avant_apres_case_procedures
       (id, case_id, procedure_order, procedure_family_key, intervention_category, intervention_slug,
        label, technique_notes, is_primary, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${gate}`,
      randomUUID(), id, procedure.procedure_order, procedure.procedure_family_key,
      procedure.intervention_category, procedure.intervention_slug, procedure.label,
      procedure.technique_notes, procedure.is_primary ? 1 : 0, now, now, ...gateValues,
    ));
  }
  for (const set of item.media_sets) {
    const before = assetByPath.get(set.before_path);
    const after = assetByPath.get(set.after_path);
    if (!before || !after) throw new Error('avant_apres_media_asset_not_registered');
    statements.push(statement(
      `INSERT INTO avant_apres_case_media_sets
       (id, case_id, set_order, label, view_key, result_delay_value, result_delay_unit,
        result_delay_label, before_path, after_path, before_asset_id, after_asset_id,
        is_cover, public_note, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${gate}`,
      randomUUID(), id, set.set_order, set.label, set.view_key, set.result_delay_value,
      set.result_delay_unit, set.result_delay_label, set.before_path, set.after_path,
      before.id, after.id, set.is_cover ? 1 : 0, set.public_note, now, now, ...gateValues,
    ));
  }
  for (const tag of item.tags) {
    statements.push(statement(
      `INSERT OR IGNORE INTO avant_apres_case_tags (case_id, tag_key, created_at)
       SELECT ?, ?, ? WHERE ${gate}`,
      id, tag, now, ...gateValues,
    ));
  }
  for (const asset of assetRows) {
    statements.push(statement(
      `UPDATE avant_apres_media_assets
       SET owner_case_id = CASE WHEN is_legacy_shared = 1 THEN owner_case_id ELSE ? END,
           status = 'attached', attached_at = coalesce(attached_at, ?)
       WHERE id = ? AND (owner_case_id IS NULL OR owner_case_id = ? OR is_legacy_shared = 1)
         AND ${gate}`,
      id, now, asset.id, id, ...gateValues,
    ));
  }
  const action = current
    ? current.status !== item.status && item.status === 'publie' ? 'publish'
      : current.status === 'publie' && item.status === 'brouillon' ? 'unpublish' : 'update'
    : item.status === 'publie' ? 'publish' : 'create';
  statements.push(statement(
    `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, metadata, created_at)
     SELECT ?, ?, 'avant_apres_case', ?, ?, ? WHERE ${gate}`,
    actor.id, action, id, JSON.stringify({ status: item.status }), now, ...gateValues,
  ));
  await db.batch(statements);

  const saved = await getCmsAvantApresCase(id);
  if (!saved || saved.updated_at !== now) throw new Error('avant_apres_case_stale');
  if (current) {
    const retained = new Set(paths);
    const oldPaths = previousSets.flatMap((set) => [set.before_path, set.after_path]);
    for (const oldPath of oldPaths) {
      if (retained.has(oldPath)) continue;
      const oldAsset = await queryFirst<{ id: string }>(
        `SELECT id FROM avant_apres_media_assets WHERE bucket = 'MEDIA' AND path = ?`,
        oldPath,
      );
      if (oldAsset) {
        await db.prepare(
          `INSERT OR IGNORE INTO avant_apres_media_deletion_queue (asset_id, delete_after, created_at)
           VALUES (?, ?, ?)`,
        ).bind(oldAsset.id, new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(), now).run();
      }
    }
  }
  return saved;
}

export async function deleteAvantApresCase(id: string) {
  const actor = await getCmsActor(['admin', 'reviewer']);
  const item = await getCmsAvantApresCase(id);
  if (!item) return;
  const now = new Date().toISOString();
  await getDatabase().batch([
    statement(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, metadata, created_at)
       SELECT ?, 'delete', 'avant_apres_case', id, '{}', ? FROM avant_apres_cases
       WHERE id = ? AND updated_at = ?`,
      actor.id, now, id, item.updated_at,
    ),
    statement(
      `DELETE FROM avant_apres_cases WHERE id = ? AND updated_at = ?`,
      id, item.updated_at,
    ),
  ]);
  if (await getCmsAvantApresCase(id)) throw new Error('avant_apres_case_stale');
}

export async function reorderAvantApresCase(caseId: string, position: number) {
  const actor = await getCmsActor(['admin', 'editor', 'reviewer']);
  const current = await queryFirst<{
    id: string;
    intervention_category: string;
    intervention_slug: string;
    status: string;
  }>(
    `SELECT id, intervention_category, intervention_slug, status
     FROM avant_apres_cases WHERE id = ?`,
    caseId,
  );
  if (!current || !current.intervention_category || !current.intervention_slug) {
    throw new Error('avant_apres_case_not_found');
  }
  const cases = await queryAll<{ id: string; status: string }>(
    `SELECT id, status FROM avant_apres_cases
     WHERE intervention_category = ? AND intervention_slug = ?
     ORDER BY case_number IS NULL, case_number, created_at, id`,
    current.intervention_category,
    current.intervention_slug,
  );
  if (!Number.isInteger(position) || position < 1 || position > cases.length) {
    throw new Error('invalid_case_position');
  }
  if (cases.some((item) => item.status === 'publie') && actor.role !== 'admin' && actor.role !== 'reviewer') {
    throw new Error('cms_publish_role_required');
  }
  const moved = cases.filter((item) => item.id !== caseId);
  moved.splice(position - 1, 0, { id: caseId, status: current.status });
  const now = new Date().toISOString();
  const db = getDatabase();
  const statements = [
    db.prepare(
      `UPDATE avant_apres_cases SET case_number = NULL WHERE intervention_category = ? AND intervention_slug = ?`,
    ).bind(current.intervention_category, current.intervention_slug),
    ...moved.map((item, index) =>
      db.prepare(
        `UPDATE avant_apres_cases SET case_number = ?, updated_by_actor_id = ?, updated_at = ?
         WHERE id = ?`,
      ).bind(index + 1, actor.id, now, item.id),
    ),
    db.prepare(
      `INSERT INTO cms_audit_events (actor_id, action, entity_type, entity_id, metadata, created_at)
       VALUES (?, 'update', 'avant_apres_case', ?, ?, ?)`,
    ).bind(actor.id, caseId, JSON.stringify({ position }), now),
  ];
  await db.batch(statements);
}
