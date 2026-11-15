-- Keep case numbers consecutive within the deleted case's intervention.
create or replace function public.delete_avant_apres_case(
  p_actor_id uuid,
  p_case_id uuid,
  p_expected_updated_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_category text;
  v_slug text;
  v_ids uuid[];
  deleted boolean;
begin
  if not public.is_active_cms_actor(p_actor_id, array['admin', 'reviewer']::public.cms_role[]) then
    raise exception using errcode = '42501', message = 'invalid_cms_actor';
  end if;

  select intervention_category, intervention_slug into v_category, v_slug
  from public.avant_apres_cases where id = p_case_id;
  if not found then return false; end if;

  -- Use the same lock as case creation to serialize numbering changes.
  perform pg_advisory_xact_lock(hashtextextended(v_category || ':' || v_slug, 0));
  deleted := public.delete_avant_apres_case_internal(p_case_id, p_expected_updated_at);
  if deleted then
    select array_agg(id order by case_number nulls last, created_at, id) into v_ids
    from public.avant_apres_cases
    where intervention_category = v_category and intervention_slug = v_slug
;

    -- Clear first to avoid collisions with the unique case number index.
    update public.avant_apres_cases set case_number = null where id = any(v_ids);
    update public.avant_apres_cases as cases set case_number = numbered.position::integer
    from unnest(v_ids) with ordinality as numbered(id, position)
    where cases.id = numbered.id;

    insert into public.cms_audit_events(actor_id, action, entity_type, entity_id)
    values (p_actor_id, 'delete', 'avant_apres_case', p_case_id);
  end if;
  return deleted;
end;
$$;
