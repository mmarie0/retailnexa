-- Live demo (owner request, Dec 3 2026): "Try the live demo" opens the real portal in a throwaway
-- business. Each visit gets its own copy (a sandbox): a fresh login that only the server knows the
-- password of, one business filled with made-up records, billing waived until the sandbox ends.
-- Nothing a visitor does is kept: the sandbox (business, its files and the login) is deleted when
-- they leave the demo, close the browser, start over, or after 2 hours, whichever comes first.
--
-- Only the server (service role) creates and deletes sandboxes: these functions are executable by
-- service_role alone (no anon or authenticated grant). Deletion is limited in SQL to
-- businesses that were created as sandboxes, so it can never touch a real customer's business.

alter table public.organizations add column sandbox_expires_at timestamptz;
create index organizations_sandbox_idx on public.organizations (sandbox_expires_at) where sandbox_expires_at is not null;
-- organizations has column-level UPDATE grants (name, legal_name, ...), so tenants can't set this column.

-- One row per sandbox login. Kept until the login itself is deleted (cascade), so a sandbox login
-- whose business is already gone is still recognised (and still can't create a real business).
create table private.demo_sandboxes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  organization_id uuid unique references public.organizations(id) on delete set null,
  business_type public.business_type not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index demo_sandboxes_expires_idx on private.demo_sandboxes (expires_at);

-- Deleting a business with ledger postings failed: when the business row cascades away, Postgres checks
-- the NO ACTION links between its own tables (e.g. journal_lines → accounts) before the rows that use
-- them are gone. Make those links checkable at commit when a transaction asks for it (DEFERRABLE
-- INITIALLY IMMEDIATE): every other statement still checks them immediately, exactly as before.
-- demo_sandbox_delete defers them for its one delete. A DB test keeps new links deferrable.
do $$
declare r record;
begin
  for r in select c.conrelid::regclass as tbl, c.conname
             from pg_catalog.pg_constraint c join pg_catalog.pg_namespace n on n.oid = c.connamespace
            where c.contype = 'f' and n.nspname = 'public' and c.confdeltype = 'a' and not c.condeferrable
              and c.confrelid in (select oid from pg_catalog.pg_class where relnamespace = 'public'::regnamespace)
  loop
    execute format('alter table %s alter constraint %I deferrable initially immediate', r.tbl, r.conname);
  end loop;
end $$;

/** True for a live-demo login. */
create or replace function private.is_demo_sandbox_user(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null and (
    exists (select 1 from private.demo_sandboxes d where d.user_id = p_user)
    or exists (select 1 from auth.users u where u.id = p_user and coalesce(u.raw_app_meta_data ->> 'demo_sandbox', '') = 'true')
  );
$$;
revoke all on function private.is_demo_sandbox_user(uuid) from public, anon, authenticated;

-- A demo login can't create a real business (create_organization, onboarding): only its sandbox.
create or replace function private.guard_sandbox_org_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.sandbox_expires_at is null and private.is_demo_sandbox_user(new.created_by) then
    raise exception 'the live demo can’t create a business. Create your own account to start one.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_sandbox_org_insert() from public, anon, authenticated;
create trigger organizations_sandbox_guard before insert on public.organizations
  for each row execute function private.guard_sandbox_org_insert();

-- A sandbox can't invite anyone.
create or replace function private.guard_sandbox_invitation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.organizations o where o.id = new.organization_id and o.sandbox_expires_at is not null) then
    raise exception 'inviting people is turned off in the live demo' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_sandbox_invitation() from public, anon, authenticated;
create trigger invitations_sandbox_guard before insert on public.invitations
  for each row execute function private.guard_sandbox_invitation();

-- The billing-waiver guard (only a superadmin may waive billing, ≤ 90 days) gains one narrow case:
-- a live-demo sandbox's own waiver, ending no later than the sandbox itself. sandbox_expires_at is
-- set only by demo_sandbox_create (service role); real businesses never have it, so nothing changes for them.
create or replace function private.guard_billing_exempt()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Ending or shortening a waiver is always allowed; granting or extending one is policed.
  if tg_op = 'UPDATE' and old.feature = 'billing.exempt'
     and (not new.enabled or (old.enabled and new.expires_at is not null and old.expires_at is not null and new.expires_at <= old.expires_at)) then
    return new;
  end if;
  if new.feature = 'billing.exempt' and new.enabled then
    if new.expires_at is not null and exists (
         select 1 from public.organizations o
          where o.id = new.organization_id and o.sandbox_expires_at is not null and new.expires_at <= o.sandbox_expires_at) then
      return new;
    end if;
    if not private.is_platform_admin(array['superadmin']::public.platform_role[]) then
      raise exception 'only a superadmin can waive billing' using errcode = '42501';
    end if;
    if new.expires_at is null or new.expires_at > now() + interval '90 days' then
      raise exception 'a billing waiver needs an end date within 90 days' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

-- #293: a sandbox keeps no history. Audit rows for a sandbox business are never written (the visitor's
-- clicks, the seed, the create), and neither are the rows its deletion would write (rows cascading away
-- after the business row is already gone; demo_sandbox_delete flags that business for its own
-- transaction). Real businesses: unchanged, every row is written and stays append-only.
create or replace function private.skip_sandbox_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.organization_id is not null and (
       new.organization_id::text = coalesce(current_setting('rn.demo_purge', true), '')
       or exists (select 1 from public.organizations o where o.id = new.organization_id and o.sandbox_expires_at is not null)) then
    return null;
  end if;
  return new;
end $$;
revoke all on function private.skip_sandbox_audit() from public, anon, authenticated;
create trigger audit_logs_skip_sandbox before insert on public.audit_logs
  for each row execute function private.skip_sandbox_audit();

/**
 * Server only: make the sandbox business for a login the server just created (marked
 * demo_sandbox in its app metadata, which only the service role can set). Returns the business id.
 */
create or replace function public.demo_sandbox_create(p_user uuid, p_business_type public.business_type, p_name text, p_location_name text, p_minutes int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_until timestamptz;
begin
  if p_business_type not in ('retail', 'wholesale') then raise exception 'invalid business type' using errcode = '22023'; end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 240 then raise exception 'invalid sandbox length' using errcode = '22023'; end if;
  if not exists (select 1 from auth.users u where u.id = p_user and coalesce(u.raw_app_meta_data ->> 'demo_sandbox', '') = 'true') then
    raise exception 'not a demo login' using errcode = '42501';
  end if;
  if exists (select 1 from public.memberships where user_id = p_user) or exists (select 1 from private.demo_sandboxes where user_id = p_user) then
    raise exception 'this demo login already has a business' using errcode = '23505';
  end if;
  -- Abuse cap: at most 500 sandboxes at once across the whole app.
  perform pg_advisory_xact_lock(hashtextextended('demo_sandbox_create', 0));
  if (select count(*) from private.demo_sandboxes where expires_at > now()) >= 500 then
    raise exception 'the live demo is busy right now. Please try again in a few minutes.' using errcode = '54000';
  end if;

  v_until := now() + make_interval(mins => p_minutes);
  insert into private.demo_sandboxes (user_id, business_type, expires_at) values (p_user, p_business_type, v_until);
  insert into public.organizations (name, business_type, timezone, created_by, is_demo, sandbox_expires_at)
  values (btrim(p_name), p_business_type, 'America/New_York', p_user, true, v_until)
  returning id into v_org;
  update private.demo_sandboxes set organization_id = v_org where user_id = p_user;
  insert into public.memberships (organization_id, user_id, role) values (v_org, p_user, 'owner');
  insert into public.locations (organization_id, name, kind, timezone)
  values (v_org, coalesce(nullif(btrim(p_location_name), ''), btrim(p_name)),
          case when p_business_type = 'wholesale' then 'warehouse' else 'store' end::public.location_kind, 'America/New_York');
  -- Billing waived for exactly as long as the sandbox lives; after that it is read-only until deleted.
  insert into public.feature_overrides (organization_id, feature, enabled, reason, expires_at)
  values (v_org, 'billing.exempt', true, 'Live demo sandbox (made-up data, deleted automatically)', v_until);
  return v_org;
end $$;
revoke all on function public.demo_sandbox_create(uuid, public.business_type, text, text, int) from public, anon, authenticated;
grant execute on function public.demo_sandbox_create(uuid, public.business_type, text, text, int) to service_role;

/** Server only: the sandbox finished filling with made-up records. */
create or replace function public.demo_sandbox_mark_seeded(p_org uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.organizations set demo_seeded_at = now() where id = p_org and sandbox_expires_at is not null;
  if not found then raise exception 'not a demo sandbox' using errcode = '22023'; end if;
end $$;
revoke all on function public.demo_sandbox_mark_seeded(uuid) from public, anon, authenticated;
grant execute on function public.demo_sandbox_mark_seeded(uuid) to service_role;

/** Server only: the uploaded files of a login's sandbox (logo, invoice scans, product photos), to remove from Storage before the business is deleted. */
create or replace function public.demo_sandbox_files(p_user uuid)
returns table (bucket_id text, name text) language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid;
begin
  select d.organization_id into v_org from private.demo_sandboxes d
    join public.organizations o on o.id = d.organization_id and o.sandbox_expires_at is not null
   where d.user_id = p_user;
  if v_org is null then return; end if;
  return query select so.bucket_id, so.name from storage.objects so
   where so.bucket_id in ('invoices', 'item-images', 'org-logos') and so.name like v_org::text || '/%';
end $$;
revoke all on function public.demo_sandbox_files(uuid) from public, anon, authenticated;
grant execute on function public.demo_sandbox_files(uuid) to service_role;

/**
 * Server only: delete a login's sandbox business and everything in it. Refuses any business that
 * wasn't created as a sandbox for this login. The login itself is deleted next through the Auth API.
 */
create or replace function public.demo_sandbox_delete(p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if not exists (select 1 from private.demo_sandboxes where user_id = p_user) then return false; end if;
  select d.organization_id into v_org from private.demo_sandboxes d where d.user_id = p_user;
  if v_org is not null then
    if exists (select 1 from public.organizations o
                where o.id = v_org and o.sandbox_expires_at is not null and o.is_demo and o.created_by = p_user) then
      set constraints all deferred;  -- links between the business's own tables are checked at commit (see top)
      perform set_config('rn.demo_purge', v_org::text, true);  -- its cascade writes no audit rows (#293)
      delete from public.organizations o where o.id = v_org;
      perform set_config('rn.demo_purge', '', true);
    end if;
  end if;
  return true;
end $$;
revoke all on function public.demo_sandbox_delete(uuid) from public, anon, authenticated;
grant execute on function public.demo_sandbox_delete(uuid) to service_role;

/** Server only: demo logins to delete (oldest first): sandbox ended, half-made, or never made. */
create or replace function public.demo_sandbox_expired(p_limit int default 50)
returns table (user_id uuid) language plpgsql stable security definer set search_path = '' as $$
begin
  return query
    select x.user_id from (
      select d.user_id, d.expires_at as since from private.demo_sandboxes d
       where d.expires_at < now() or d.organization_id is null and d.created_at < now() - interval '10 minutes'
      union all
      -- A demo login whose sandbox was never made (the server stopped between the two steps).
      select u.id, u.created_at from auth.users u
       where coalesce(u.raw_app_meta_data ->> 'demo_sandbox', '') = 'true'
         and u.created_at < now() - interval '10 minutes'
         and not exists (select 1 from private.demo_sandboxes d where d.user_id = u.id)
    ) x
    order by x.since limit greatest(1, least(coalesce(p_limit, 50), 500));
end $$;
revoke all on function public.demo_sandbox_expired(int) from public, anon, authenticated;
grant execute on function public.demo_sandbox_expired(int) to service_role;
