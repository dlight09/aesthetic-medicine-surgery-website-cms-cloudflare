-- Keep consent history unchanged while removing it as a publication prerequisite.
create or replace function public.save_avant_apres_case_internal(
  p_case_id uuid,
  p_expected_updated_at timestamptz,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_case_id uuid := coalesce(p_case_id, gen_random_uuid());
  v_current public.avant_apres_cases%rowtype;
  v_category text := nullif(btrim(p_payload->>'intervention_category'), '');
  v_slug text := nullif(btrim(p_payload->>'intervention_slug'), '');
  v_status text := case when p_payload->>'status' = 'publie' then 'publie' else 'brouillon' end;
  v_case_number integer;
  v_primary_count integer := 0;
  v_item jsonb;
  v_intervention_id uuid;
  v_asset_id uuid;
  v_before_asset_id uuid;
  v_after_asset_id uuid;
  v_before_path text;
  v_after_path text;
  v_cover jsonb;
  v_old_assets uuid[] := array[]::uuid[];
begin
  if p_case_id is not null then
    select * into v_current from public.avant_apres_cases where id = p_case_id for update;
    if not found then raise exception using errcode = 'P0002', message = 'avant_apres_case_not_found'; end if;
    if p_expected_updated_at is null or v_current.updated_at is distinct from p_expected_updated_at then
      raise exception using errcode = '40001', message = 'avant_apres_case_stale';
    end if;
    select coalesce(array_agg(asset_id), array[]::uuid[]) into v_old_assets
    from (
      select before_asset_id as asset_id from public.avant_apres_cases where id = v_case_id
      union select after_asset_id from public.avant_apres_cases where id = v_case_id
      union select before_asset_id from public.avant_apres_case_media_sets where case_id = v_case_id
      union select after_asset_id from public.avant_apres_case_media_sets where case_id = v_case_id
    ) old_refs where asset_id is not null;
  elsif p_expected_updated_at is not null then
    raise exception using errcode = '22023', message = 'expected_updated_at_not_allowed_on_create';
  end if;

  if nullif(btrim(p_payload->>'title'), '') is null then
    raise exception using errcode = '23514', message = 'avant_apres_title_required';
  end if;
  if v_category is null or v_slug is null then
    raise exception using errcode = '23514', message = 'avant_apres_primary_intervention_required';
  end if;
  v_cover := coalesce((
    select value from jsonb_array_elements(coalesce(p_payload->'media_sets', '[]'::jsonb))
    where coalesce((value->>'is_cover')::boolean, false)
    order by coalesce((value->>'set_order')::integer, 1) limit 1
  ), (p_payload->'media_sets')->0);
  v_before_path := coalesce(nullif(btrim(p_payload->>'before_path'), ''), nullif(btrim(v_cover->>'before_path'), ''));
  v_after_path := coalesce(nullif(btrim(p_payload->>'after_path'), ''), nullif(btrim(v_cover->>'after_path'), ''));

  if v_status = 'publie' and (v_before_path is null or v_after_path is null) then
    raise exception using errcode = '23514', message = 'avant_apres_complete_media_required';
  end if;

  if v_before_path is not null then
    v_before_asset_id := nullif(p_payload->>'before_asset_id', '')::uuid;
    select id into v_before_asset_id from public.avant_apres_media_assets
    where bucket = coalesce(nullif(p_payload->>'media_bucket', ''), 'avant-apres')
      and path = v_before_path and (v_before_asset_id is null or id = v_before_asset_id) and status <> 'deleting';
    if not found then raise exception using errcode = '23503', message = 'avant_apres_before_asset_not_registered'; end if;
  end if;
  if v_after_path is not null then
    v_after_asset_id := nullif(p_payload->>'after_asset_id', '')::uuid;
    select id into v_after_asset_id from public.avant_apres_media_assets
    where bucket = coalesce(nullif(p_payload->>'media_bucket', ''), 'avant-apres')
      and path = v_after_path and (v_after_asset_id is null or id = v_after_asset_id) and status <> 'deleting';
    if not found then raise exception using errcode = '23503', message = 'avant_apres_after_asset_not_registered'; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_category || ':' || v_slug, 0));
  if p_case_id is null or v_current.intervention_category is distinct from v_category or v_current.intervention_slug is distinct from v_slug then
    select coalesce(max(case_number), 0) + 1 into v_case_number
    from public.avant_apres_cases
    where intervention_category = v_category and intervention_slug = v_slug and id <> v_case_id;
  else
    v_case_number := v_current.case_number;
  end if;

  if p_case_id is null then
    insert into public.avant_apres_cases (
      id, title, description, intervention_category, intervention_slug, case_number, status,
      consent, consent_date, internal_ref, before_path, after_path, before_asset_id, after_asset_id,
      family_key, summary, clinical_context, result_overview, featured
    ) values (
      v_case_id, btrim(p_payload->>'title'), nullif(p_payload->>'description', ''), v_category, v_slug,
      v_case_number, v_status, coalesce((p_payload->>'consent')::boolean, false),
      nullif(p_payload->>'consent_date', '')::date, nullif(p_payload->>'internal_ref', ''),
      v_before_path, v_after_path, v_before_asset_id, v_after_asset_id, nullif(p_payload->>'family_key', ''),
      nullif(p_payload->>'summary', ''), nullif(p_payload->>'clinical_context', ''),
      nullif(p_payload->>'result_overview', ''), coalesce((p_payload->>'featured')::boolean, false)
    );
  else
    update public.avant_apres_cases set
      title = btrim(p_payload->>'title'), description = nullif(p_payload->>'description', ''),
      intervention_category = v_category, intervention_slug = v_slug, case_number = v_case_number,
      status = v_status, consent = coalesce((p_payload->>'consent')::boolean, false),
      consent_date = nullif(p_payload->>'consent_date', '')::date,
      internal_ref = nullif(p_payload->>'internal_ref', ''), before_path = v_before_path,
      after_path = v_after_path, before_asset_id = v_before_asset_id, after_asset_id = v_after_asset_id,
      family_key = nullif(p_payload->>'family_key', ''), summary = nullif(p_payload->>'summary', ''),
      clinical_context = nullif(p_payload->>'clinical_context', ''),
      result_overview = nullif(p_payload->>'result_overview', ''),
      featured = coalesce((p_payload->>'featured')::boolean, false)
    where id = v_case_id;
  end if;

  delete from public.avant_apres_case_interventions where case_id = v_case_id;
  if jsonb_array_length(coalesce(p_payload->'interventions', '[]'::jsonb)) > 0 then
    for v_item in select value from jsonb_array_elements(p_payload->'interventions') loop
      v_intervention_id := nullif(v_item->>'intervention_id', '')::uuid;
      if not exists (select 1 from public.interventions where id = v_intervention_id) then
        raise exception using errcode = '23503', message = 'avant_apres_intervention_not_found';
      end if;
      insert into public.avant_apres_case_interventions(case_id, intervention_id, association_order, is_primary)
      values (v_case_id, v_intervention_id, coalesce((v_item->>'association_order')::integer, 1), coalesce((v_item->>'is_primary')::boolean, false));
      if coalesce((v_item->>'is_primary')::boolean, false) then v_primary_count := v_primary_count + 1; end if;
    end loop;
  else
    select id into v_intervention_id from public.interventions where category = v_category and slug = v_slug;
    if not found then raise exception using errcode = '23503', message = 'avant_apres_primary_intervention_not_found'; end if;
    insert into public.avant_apres_case_interventions(case_id, intervention_id, is_primary)
    values (v_case_id, v_intervention_id, true);
    v_primary_count := 1;
  end if;
  if v_primary_count <> 1 then
    raise exception using errcode = '23514', message = 'avant_apres_exactly_one_primary_intervention_required';
  end if;
  if not exists (
    select 1 from public.avant_apres_case_interventions ci join public.interventions i on i.id = ci.intervention_id
    where ci.case_id = v_case_id and ci.is_primary and i.category = v_category and i.slug = v_slug
  ) then
    raise exception using errcode = '23514', message = 'avant_apres_primary_intervention_mismatch';
  end if;

  delete from public.avant_apres_case_patient_context where case_id = v_case_id;
  if jsonb_typeof(p_payload->'patient_context') = 'object' then
    v_item := p_payload->'patient_context';
    insert into public.avant_apres_case_patient_context (
      case_id, patient_sex, patient_age, weight_kg, smoking_status, pregnancies_count,
      post_bariatric, revision_case, prior_surgery, history_notes
    ) values (
      v_case_id, nullif(v_item->>'patient_sex', ''), nullif(v_item->>'patient_age', '')::integer,
      nullif(v_item->>'weight_kg', '')::numeric, nullif(v_item->>'smoking_status', ''),
      nullif(v_item->>'pregnancies_count', '')::integer, nullif(v_item->>'post_bariatric', '')::boolean,
      nullif(v_item->>'revision_case', '')::boolean, nullif(v_item->>'prior_surgery', '')::boolean,
      nullif(v_item->>'history_notes', '')
    );
  end if;

  delete from public.avant_apres_case_procedures where case_id = v_case_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_payload->'procedures', '[]'::jsonb)) loop
    if nullif(btrim(v_item->>'label'), '') is not null then
      insert into public.avant_apres_case_procedures (
        case_id, procedure_order, procedure_family_key, intervention_category,
        intervention_slug, label, technique_notes, is_primary
      ) values (
        v_case_id, coalesce((v_item->>'procedure_order')::integer, 1),
        nullif(v_item->>'procedure_family_key', ''), nullif(v_item->>'intervention_category', ''),
        nullif(v_item->>'intervention_slug', ''), btrim(v_item->>'label'),
        nullif(v_item->>'technique_notes', ''), coalesce((v_item->>'is_primary')::boolean, false)
      );
    end if;
  end loop;

  delete from public.avant_apres_case_media_sets where case_id = v_case_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_payload->'media_sets', '[]'::jsonb)) loop
    v_before_path := nullif(btrim(v_item->>'before_path'), '');
    v_after_path := nullif(btrim(v_item->>'after_path'), '');
    if v_before_path is null or v_after_path is null then
      raise exception using errcode = '23514', message = 'avant_apres_media_pair_incomplete';
    end if;
    v_before_asset_id := nullif(v_item->>'before_asset_id', '')::uuid;
    select id into v_before_asset_id from public.avant_apres_media_assets
      where bucket = coalesce(nullif(p_payload->>'media_bucket', ''), 'avant-apres') and path = v_before_path
        and (v_before_asset_id is null or id = v_before_asset_id) and status <> 'deleting';
    if not found then raise exception using errcode = '23503', message = 'avant_apres_media_asset_not_registered'; end if;
    v_after_asset_id := nullif(v_item->>'after_asset_id', '')::uuid;
    select id into v_after_asset_id from public.avant_apres_media_assets
      where bucket = coalesce(nullif(p_payload->>'media_bucket', ''), 'avant-apres') and path = v_after_path
        and (v_after_asset_id is null or id = v_after_asset_id) and status <> 'deleting';
    if not found then raise exception using errcode = '23503', message = 'avant_apres_media_asset_not_registered'; end if;
    insert into public.avant_apres_case_media_sets (
      id, case_id, set_order, label, view_key, result_delay_value, result_delay_unit,
      result_delay_label, before_path, after_path, before_asset_id, after_asset_id, is_cover, public_note
    ) values (
      coalesce(nullif(v_item->>'id', '')::uuid, gen_random_uuid()), v_case_id,
      coalesce((v_item->>'set_order')::integer, 1), nullif(v_item->>'label', ''),
      nullif(v_item->>'view_key', ''), nullif(v_item->>'result_delay_value', '')::integer,
      nullif(v_item->>'result_delay_unit', ''), nullif(v_item->>'result_delay_label', ''),
      v_before_path, v_after_path, v_before_asset_id, v_after_asset_id,
      coalesce((v_item->>'is_cover')::boolean, false), nullif(v_item->>'public_note', '')
    );
  end loop;
  if v_status = 'publie' and not exists (
    select 1 from public.avant_apres_case_media_sets where case_id = v_case_id and is_cover
  ) then
    raise exception using errcode = '23514', message = 'avant_apres_cover_media_required';
  end if;

  delete from public.avant_apres_case_tags where case_id = v_case_id;
  for v_item in select value from jsonb_array_elements(coalesce(p_payload->'tags', '[]'::jsonb)) loop
    if nullif(btrim(v_item #>> '{}'), '') is not null then
      insert into public.avant_apres_case_tags(case_id, tag_key)
      values (v_case_id, btrim(v_item #>> '{}')) on conflict do nothing;
    end if;
  end loop;

  for v_asset_id in
    select distinct asset_id from (
      select before_asset_id as asset_id from public.avant_apres_cases where id = v_case_id
      union select after_asset_id from public.avant_apres_cases where id = v_case_id
      union select before_asset_id from public.avant_apres_case_media_sets where case_id = v_case_id
      union select after_asset_id from public.avant_apres_case_media_sets where case_id = v_case_id
    ) refs where asset_id is not null
  loop
    if exists (
      select 1 from public.avant_apres_media_assets
      where id = v_asset_id and status = 'deleting'
    ) then raise exception using errcode = '55000', message = 'avant_apres_asset_deletion_in_progress'; end if;
    update public.avant_apres_media_assets set
      owner_case_id = case when is_legacy_shared then owner_case_id else v_case_id end,
      status = 'attached', attached_at = coalesce(attached_at, now())
    where id = v_asset_id and (owner_case_id is null or owner_case_id = v_case_id or is_legacy_shared);
    if not found then raise exception using errcode = '23514', message = 'avant_apres_asset_owned_by_another_case'; end if;
    delete from public.avant_apres_media_deletion_queue where asset_id = v_asset_id;
  end loop;

  for v_asset_id in select unnest(v_old_assets) loop
    if not exists (
      select 1 from public.avant_apres_cases where before_asset_id = v_asset_id or after_asset_id = v_asset_id
      union all
      select 1 from public.avant_apres_case_media_sets where before_asset_id = v_asset_id or after_asset_id = v_asset_id
    ) then
      insert into public.avant_apres_media_deletion_queue(asset_id, delete_after)
      values (v_asset_id, now() + interval '24 hours')
      on conflict (asset_id) do update set delete_after = excluded.delete_after, last_error = null;
    end if;
  end loop;

  return v_case_id;
end;
$$;
