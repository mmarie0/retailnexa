-- #199: an owner whose businesses aren't paid (or waived) can't create more businesses.
create or replace function public.create_organization(
  p_name text, p_business_type public.business_type, p_location_name text default null,
  p_timezone text default 'America/New_York'
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := private.require_user();
  v_org uuid;
  v_unpaid text;
begin
  perform pg_advisory_xact_lock(hashtextextended('create_organization:' || v_user::text, 0));
  if (select count(*) from public.organizations where created_by = v_user) >= 5 then
    raise exception 'organization limit reached for this user' using errcode = '54000';
  end if;
  -- #199: another business only when every business you own (and haven't closed) is paid, trialing,
  -- in its past-due grace period, or waived. The first business is always allowed; platform admins are exempt.
  if not private.is_platform_admin() then
    select o.name into v_unpaid
      from public.memberships m join public.organizations o on o.id = m.organization_id
     where m.user_id = v_user and m.role = 'owner' and m.status = 'active' and o.status <> 'closed'
       and not private.org_is_writable(o.id)
     order by o.created_at limit 1;
    if found then
      raise exception 'finish setting up billing for your other business before adding another one'
        using errcode = '55000', detail = v_unpaid;
    end if;
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'invalid timezone' using errcode = '22023';
  end if;

  insert into public.organizations (name, business_type, timezone, created_by)
  values (btrim(p_name), p_business_type, p_timezone, v_user)
  returning id into v_org;

  insert into public.memberships (organization_id, user_id, role) values (v_org, v_user, 'owner');

  insert into public.locations (organization_id, name, kind, timezone)
  values (v_org, coalesce(nullif(btrim(p_location_name), ''), btrim(p_name)),
          case when p_business_type = 'wholesale' then 'warehouse' else 'store' end::public.location_kind,
          p_timezone);

  perform private.log_audit(v_org, 'user', 'organization.created', 'organization', v_org::text,
    jsonb_build_object('business_type', p_business_type));
  return v_org;
end $$;
