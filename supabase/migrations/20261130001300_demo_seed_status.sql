-- #188: record when a demo business finished filling with made-up data, so a seed
-- that failed partway can be noticed and replaced instead of counting as done.

alter table public.organizations add column demo_seeded_at timestamptz;

-- The demos that exist today were filled when they were created.
update public.organizations set demo_seeded_at = created_at where is_demo and demo_seeded_at is null;

-- organizations has column-level UPDATE grants (name, legal_name, ...), so tenants can't set this column.

create or replace function public.admin_mark_demo_seeded(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_platform_admin(array['superadmin']::public.platform_role[]) then raise exception 'permission denied' using errcode = '42501'; end if;
  if private.member_role(p_org) is distinct from 'owner' then raise exception 'you must own the demo business' using errcode = '42501'; end if;
  if not exists (select 1 from public.organizations where id = p_org and is_demo) then raise exception 'not a demo business' using errcode = '22023'; end if;
  update public.organizations set demo_seeded_at = now() where id = p_org;
  perform private.log_audit(p_org, 'platform_admin', 'organization.demo_seeded', 'organization', p_org::text, '{}'::jsonb);
end $$;
revoke all on function public.admin_mark_demo_seeded(uuid) from public, anon;
grant execute on function public.admin_mark_demo_seeded(uuid) to authenticated;
