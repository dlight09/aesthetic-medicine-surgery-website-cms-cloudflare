-- Add the CMS entry as a draft for clinical content to be completed and reviewed.
insert into public.interventions (slug, category, title, description, body_md, status, created_by_actor_id, updated_by_actor_id)
values ('mommy-makeover', 'silhouette', 'Mommy Makeover', '', '', 'brouillon', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001')
on conflict (slug) do nothing;
