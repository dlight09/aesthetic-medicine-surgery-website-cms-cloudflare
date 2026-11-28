CREATE TABLE cms_actors (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT UNIQUE,
  display_name TEXT NOT NULL CHECK (length(trim(display_name)) > 0),
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor', 'reviewer', 'intake')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  deactivated_at TEXT,
  CHECK (active = 1 OR deactivated_at IS NOT NULL)
);

CREATE TABLE cms_audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL REFERENCES cms_actors(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  entity_key TEXT,
  metadata TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX cms_audit_events_entity_idx ON cms_audit_events(entity_type, entity_id, created_at DESC);
CREATE INDEX cms_audit_events_actor_idx ON cms_audit_events(actor_id, created_at DESC);

CREATE TABLE interventions (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL CHECK (category IN (
    'medecine-esthetique', 'visage', 'silhouette', 'seins',
    'chirurgie-reparatrice', 'chirurgie-de-la-main', 'intime'
  )),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  body_md TEXT NOT NULL DEFAULT '',
  content_blocks TEXT,
  "order" INTEGER,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon', 'publie')),
  seo_title TEXT,
  seo_description TEXT,
  template_kind TEXT NOT NULL DEFAULT 'legacy_blocks' CHECK (template_kind IN ('legacy_blocks', 'seo_v1', 'seo_v2')),
  hero_image_src TEXT,
  hero_image_alt TEXT,
  seo_page_data TEXT,
  reviewer_name TEXT,
  reviewed_at TEXT,
  reviewed_by_actor_id TEXT REFERENCES cms_actors(id),
  clinical_safety_reviewed_at TEXT,
  clinical_safety_reviewed_by_actor_id TEXT REFERENCES cms_actors(id),
  created_by_actor_id TEXT REFERENCES cms_actors(id),
  updated_by_actor_id TEXT REFERENCES cms_actors(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX interventions_status_idx ON interventions(status);
CREATE INDEX interventions_category_order_idx ON interventions(category, "order");
CREATE INDEX interventions_updated_at_idx ON interventions(updated_at DESC);

CREATE TABLE blog_posts (
  id TEXT PRIMARY KEY NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon', 'publie')),
  published_at TEXT,
  seo_title TEXT,
  seo_description TEXT,
  content_blocks TEXT NOT NULL DEFAULT '[]',
  reviewer_name TEXT,
  reviewed_at TEXT,
  reviewed_by_actor_id TEXT REFERENCES cms_actors(id),
  clinical_safety_reviewed_at TEXT,
  clinical_safety_reviewed_by_actor_id TEXT REFERENCES cms_actors(id),
  created_by_actor_id TEXT REFERENCES cms_actors(id),
  updated_by_actor_id TEXT REFERENCES cms_actors(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX blog_posts_status_idx ON blog_posts(status);
CREATE INDEX blog_posts_published_at_idx ON blog_posts(published_at DESC);
CREATE INDEX blog_posts_updated_at_idx ON blog_posts(updated_at DESC);

CREATE TABLE blog_intervention_links (
  blog_slug TEXT NOT NULL REFERENCES blog_posts(slug) ON DELETE CASCADE,
  intervention_slug TEXT NOT NULL REFERENCES interventions(slug) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  context TEXT NOT NULL DEFAULT 'both' CHECK (context IN ('from_blog', 'from_intervention', 'both')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (blog_slug, intervention_slug)
);
CREATE INDEX blog_intervention_links_blog_idx ON blog_intervention_links(blog_slug, position);
CREATE INDEX blog_intervention_links_intervention_idx ON blog_intervention_links(intervention_slug, position);

CREATE TABLE content_revisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_type TEXT NOT NULL CHECK (content_type IN ('blog_post', 'intervention')),
  record_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  actor_id TEXT REFERENCES cms_actors(id),
  created_at TEXT NOT NULL
);
CREATE INDEX content_revisions_record_idx ON content_revisions(content_type, record_id, created_at DESC);

CREATE TABLE booking_requests (
  id TEXT PRIMARY KEY NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  age INTEGER CHECK (age IS NULL OR (age > 0 AND age <= 120)),
  weight_kg REAL CHECK (weight_kg IS NULL OR (weight_kg > 0 AND weight_kg <= 500)),
  height_cm REAL CHECK (height_cm IS NULL OR (height_cm > 0 AND height_cm <= 300)),
  has_medical_history INTEGER CHECK (has_medical_history IS NULL OR has_medical_history IN (0, 1)),
  medical_history TEXT,
  previous_surgeries TEXT,
  daily_medications TEXT,
  smoking_status TEXT CHECK (smoking_status IS NULL OR smoking_status IN ('yes', 'no')),
  intervention_category TEXT,
  desired_date TEXT,
  photo_paths TEXT NOT NULL DEFAULT '[]',
  consent_at TEXT NOT NULL,
  photo_consent_at TEXT,
  photo_consent_version TEXT,
  status TEXT NOT NULL DEFAULT 'nouveau' CHECK (status IN ('nouveau', 'contacte', 'planifie', 'cloture')),
  updated_by_actor_id TEXT REFERENCES cms_actors(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX booking_requests_created_at_idx ON booking_requests(created_at DESC);

CREATE TABLE avant_apres_cases (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  intervention_category TEXT,
  intervention_slug TEXT,
  case_number INTEGER,
  status TEXT NOT NULL DEFAULT 'brouillon' CHECK (status IN ('brouillon', 'publie')),
  consent INTEGER NOT NULL DEFAULT 0 CHECK (consent IN (0, 1)),
  consent_date TEXT,
  internal_ref TEXT,
  before_path TEXT,
  after_path TEXT,
  before_asset_id TEXT,
  after_asset_id TEXT,
  family_key TEXT,
  summary TEXT,
  clinical_context TEXT,
  result_overview TEXT,
  featured INTEGER NOT NULL DEFAULT 0 CHECK (featured IN (0, 1)),
  created_by_actor_id TEXT REFERENCES cms_actors(id),
  updated_by_actor_id TEXT REFERENCES cms_actors(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX avant_apres_cases_status_idx ON avant_apres_cases(status);
CREATE INDEX avant_apres_cases_category_slug_idx ON avant_apres_cases(intervention_category, intervention_slug);
CREATE INDEX avant_apres_cases_updated_at_idx ON avant_apres_cases(updated_at DESC);
CREATE UNIQUE INDEX avant_apres_cases_number_unique_idx
  ON avant_apres_cases(intervention_category, intervention_slug, case_number)
  WHERE case_number IS NOT NULL;

CREATE TABLE avant_apres_case_patient_context (
  case_id TEXT PRIMARY KEY NOT NULL REFERENCES avant_apres_cases(id) ON DELETE CASCADE,
  patient_sex TEXT,
  patient_age INTEGER,
  weight_kg REAL,
  smoking_status TEXT CHECK (smoking_status IS NULL OR smoking_status IN ('smoker', 'non_smoker', 'former', 'unknown')),
  pregnancies_count INTEGER,
  post_bariatric INTEGER,
  revision_case INTEGER,
  prior_surgery INTEGER,
  history_notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE avant_apres_case_procedures (
  id TEXT PRIMARY KEY NOT NULL,
  case_id TEXT NOT NULL REFERENCES avant_apres_cases(id) ON DELETE CASCADE,
  procedure_order INTEGER NOT NULL DEFAULT 1,
  procedure_family_key TEXT,
  intervention_category TEXT,
  intervention_slug TEXT,
  label TEXT NOT NULL,
  technique_notes TEXT,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX avant_apres_case_procedures_case_idx ON avant_apres_case_procedures(case_id, procedure_order);

CREATE TABLE avant_apres_case_media_sets (
  id TEXT PRIMARY KEY NOT NULL,
  case_id TEXT NOT NULL REFERENCES avant_apres_cases(id) ON DELETE CASCADE,
  set_order INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  view_key TEXT,
  result_delay_value INTEGER,
  result_delay_unit TEXT CHECK (result_delay_unit IS NULL OR result_delay_unit IN ('days', 'weeks', 'months', 'years')),
  result_delay_label TEXT,
  before_path TEXT NOT NULL,
  after_path TEXT NOT NULL,
  before_asset_id TEXT,
  after_asset_id TEXT,
  is_cover INTEGER NOT NULL DEFAULT 0 CHECK (is_cover IN (0, 1)),
  public_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX avant_apres_case_media_sets_case_idx ON avant_apres_case_media_sets(case_id, set_order);

CREATE TABLE avant_apres_case_tags (
  case_id TEXT NOT NULL REFERENCES avant_apres_cases(id) ON DELETE CASCADE,
  tag_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (case_id, tag_key)
);
CREATE INDEX avant_apres_case_tags_tag_idx ON avant_apres_case_tags(tag_key);

CREATE TABLE avant_apres_case_interventions (
  case_id TEXT NOT NULL REFERENCES avant_apres_cases(id) ON DELETE CASCADE,
  intervention_id TEXT NOT NULL REFERENCES interventions(id) ON DELETE RESTRICT,
  association_order INTEGER NOT NULL DEFAULT 1 CHECK (association_order > 0),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (case_id, intervention_id)
);
CREATE UNIQUE INDEX avant_apres_case_interventions_one_primary_idx
  ON avant_apres_case_interventions(case_id) WHERE is_primary = 1;
CREATE INDEX avant_apres_case_interventions_intervention_idx
  ON avant_apres_case_interventions(intervention_id, case_id);

CREATE TABLE avant_apres_media_assets (
  id TEXT PRIMARY KEY NOT NULL,
  bucket TEXT NOT NULL,
  path TEXT NOT NULL,
  owner_case_id TEXT REFERENCES avant_apres_cases(id) ON DELETE SET NULL,
  content_type TEXT,
  original_filename TEXT,
  byte_size INTEGER CHECK (byte_size IS NULL OR byte_size >= 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'attached', 'deleting')),
  is_legacy_shared INTEGER NOT NULL DEFAULT 0 CHECK (is_legacy_shared IN (0, 1)),
  created_at TEXT NOT NULL,
  attached_at TEXT,
  UNIQUE (bucket, path)
);

CREATE TABLE avant_apres_media_deletion_queue (
  asset_id TEXT PRIMARY KEY NOT NULL REFERENCES avant_apres_media_assets(id) ON DELETE CASCADE,
  delete_after TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX avant_apres_media_deletion_queue_due_idx ON avant_apres_media_deletion_queue(delete_after);
