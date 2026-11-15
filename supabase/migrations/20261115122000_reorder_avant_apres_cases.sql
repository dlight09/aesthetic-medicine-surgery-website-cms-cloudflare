-- Normalize numbering transactionally, preserving the current order.
create function public.normalize_avant_apres_numbers(p_category text, p_slug text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_ids uuid[];
begin
  select array_agg(id order by case_number nulls last, created_at, id) into v_ids
  from public.avant_apres_cases where intervention_category = p_category and intervention_slug = p_slug;
  update public.avant_apres_cases set case_number = null where id = any(v_ids);
  update public.avant_apres_cases c set case_number = n.position::integer
  from unnest(v_ids) with ordinality n(id, position) where c.id = n.id;
end; $$;
revoke all on function public.normalize_avant_apres_numbers(text, text) from public, anon, authenticated, service_role;

create function public.reorder_avant_apres_case(p_actor_id uuid, p_case_id uuid, p_position integer)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_category text; v_slug text; v_ids uuid[]; v_count integer;
begin
  if not public.is_active_cms_actor(p_actor_id, array['admin', 'editor', 'reviewer']::public.cms_role[]) then
    raise exception using errcode = '42501', message = 'invalid_cms_actor';
  end if;
  select intervention_category, intervention_slug into v_category, v_slug from public.avant_apres_cases where id = p_case_id;
  if not found or v_category is null or v_slug is null then raise exception 'avant_apres_case_not_found'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_category || ':' || v_slug, 0));
  if not exists (select 1 from public.avant_apres_cases where id = p_case_id and intervention_category = v_category and intervention_slug = v_slug) then
    raise exception 'avant_apres_case_changed';
  end if;
  if exists (select 1 from public.avant_apres_cases where intervention_category = v_category and intervention_slug = v_slug and status = 'publie')
     and not public.is_active_cms_actor(p_actor_id, array['admin', 'reviewer']::public.cms_role[]) then
    raise exception using errcode = '42501', message = 'cms_publish_role_required';
  end if;
  select array_agg(id order by case_number nulls last, created_at, id) into v_ids
  from public.avant_apres_cases where intervention_category = v_category and intervention_slug = v_slug and id <> p_case_id;
  v_count := coalesce(array_length(v_ids, 1), 0) + 1;
  if p_position < 1 or p_position > v_count then raise exception 'invalid_case_position'; end if;
  v_ids := coalesce(v_ids[1:p_position-1], array[]::uuid[]) || array[p_case_id] || coalesce(v_ids[p_position:v_count], array[]::uuid[]);
  update public.avant_apres_cases set case_number = null where id = any(v_ids);
  update public.avant_apres_cases c set case_number = n.position::integer
  from unnest(v_ids) with ordinality n(id, position) where c.id = n.id;
  insert into public.cms_audit_events(actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, 'update', 'avant_apres_case', p_case_id, jsonb_build_object('position', p_position));
end; $$;
revoke all on function public.reorder_avant_apres_case(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.reorder_avant_apres_case(uuid, uuid, integer) to service_role;

create or replace function public.save_avant_apres_case(
  p_actor_id uuid,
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
  result_id uuid;
  previous_status text;
  actor_role public.cms_role;
  old_category text;
  old_slug text;
  new_category text := nullif(btrim(p_payload->>'intervention_category'), '');
  new_slug text := nullif(btrim(p_payload->>'intervention_slug'), '');
  lock_key bigint;
begin
  if not public.is_active_cms_actor(p_actor_id, array['admin', 'editor', 'reviewer']::public.cms_role[]) then
    raise exception using errcode = '42501', message = 'invalid_cms_actor';
  end if;
  if p_case_id is not null then
    select status, intervention_category, intervention_slug into previous_status, old_category, old_slug from public.avant_apres_cases where id = p_case_id;
  end if;
  for lock_key in select distinct k from unnest(array[hashtextextended(old_category || ':' || old_slug, 0), hashtextextended(new_category || ':' || new_slug, 0)]) k where k is not null order by k loop
    perform pg_advisory_xact_lock(lock_key);
  end loop;
  select role into actor_role from public.cms_actors where id = p_actor_id;
  if (previous_status = 'publie' or p_payload->>'status' = 'publie') and actor_role not in ('admin', 'reviewer') then
    raise exception using errcode = '42501', message = 'cms_publish_role_required';
  end if;
  perform set_config('cms.actor_id', p_actor_id::text, true);
  result_id := public.save_avant_apres_case_internal(p_case_id, p_expected_updated_at, p_payload);
  if old_category is distinct from new_category or old_slug is distinct from new_slug then
    if old_category is not null and old_slug is not null then perform public.normalize_avant_apres_numbers(old_category, old_slug); end if;
  end if;
  perform public.normalize_avant_apres_numbers(new_category, new_slug);
  update public.avant_apres_cases set
    created_by_actor_id = coalesce(created_by_actor_id, p_actor_id), updated_by_actor_id = p_actor_id
  where id = result_id;
  insert into public.cms_audit_events(actor_id, action, entity_type, entity_id, metadata)
  values (p_actor_id,
    case when p_payload->>'status' = 'publie' and coalesce(previous_status, '') <> 'publie' then 'publish'
      when previous_status = 'publie' and p_payload->>'status' = 'brouillon' then 'unpublish'
      when p_case_id is null then 'create' else 'update' end,
    'avant_apres_case', result_id, jsonb_build_object('status', p_payload->>'status'));
  return result_id;
end;
$$;
-- Repair existing gaps and missing numbers without changing the relative order.
do $$
declare group_row record;
begin
  for group_row in select distinct intervention_category, intervention_slug from public.avant_apres_cases
    where intervention_category is not null and intervention_slug is not null
  loop
    perform pg_advisory_xact_lock(hashtextextended(group_row.intervention_category || ':' || group_row.intervention_slug, 0));
    perform public.normalize_avant_apres_numbers(group_row.intervention_category, group_row.intervention_slug);
  end loop;
end; $$;
