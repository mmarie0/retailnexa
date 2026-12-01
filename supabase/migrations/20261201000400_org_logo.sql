-- #230: a business logo at the top of the app header.
-- Additive only: a private bucket, four storage policies and one column. No new functions.
--
-- One object per business, always at {org_id}/logo (the server action never uses the uploaded file's
-- name). The bucket itself enforces PNG/JPEG/WebP and 1 MB; the server action also checks the file
-- signature. SVG is not allowed (it can carry script when opened directly).
-- Write (upload, replace, remove): someone with org.manage in a business that isn't read-only, the
-- same rule as editing the business profile (org_update). Read: active members of that business.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-logos', 'org-logos', false, 1048576, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- The CASE keeps the uuid cast from running on any other name (it would raise instead of denying).
create policy org_logos_select on storage.objects for select to authenticated
  using (bucket_id = 'org-logos' and case
    when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo$'
      then private.is_org_member(split_part(name, '/', 1)::uuid)
    else false end);

create policy org_logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'org-logos' and case
    when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo$'
      then private.has_permission(split_part(name, '/', 1)::uuid, 'org.manage') and private.org_is_writable(split_part(name, '/', 1)::uuid)
    else false end);

-- Replacing the logo (upsert) updates the same object.
create policy org_logos_update on storage.objects for update to authenticated
  using (bucket_id = 'org-logos' and case
    when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo$'
      then private.has_permission(split_part(name, '/', 1)::uuid, 'org.manage') and private.org_is_writable(split_part(name, '/', 1)::uuid)
    else false end)
  with check (bucket_id = 'org-logos' and case
    when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo$'
      then private.has_permission(split_part(name, '/', 1)::uuid, 'org.manage') and private.org_is_writable(split_part(name, '/', 1)::uuid)
    else false end);

create policy org_logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'org-logos' and case
    when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/logo$'
      then private.has_permission(split_part(name, '/', 1)::uuid, 'org.manage') and private.org_is_writable(split_part(name, '/', 1)::uuid)
    else false end);

-- When the logo last changed (null = no logo). The header uses it to skip the download when there's
-- no logo and as the cache key for the image. Written only through the org_update policy (org.manage,
-- not read-only); it's a hint, so the header still falls back to the RetailNexa mark if the file is gone.
alter table public.organizations add column logo_updated_at timestamptz;
grant update (logo_updated_at) on public.organizations to authenticated;
