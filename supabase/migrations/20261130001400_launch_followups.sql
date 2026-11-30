-- Launch follow-ups (#79): two small database fixes.

-- 1. #208 follow-up: "Undo deposit" is only for checks and cash. ACH, Zelle, card and other payments get
--    their deposit date automatically when they're recorded, and nothing can mark them deposited again,
--    so undoing it made them drop out of the deposited total for good.
create or replace function public.unmark_payment_deposited(p_org uuid, p_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_exp uuid; v_method text; n int;
begin
  perform private.ws_guard(p_org, 'wholesale.receivables.manage');
  select expected_payment_id, method into v_exp, v_method from public.customer_payments where id = p_id and organization_id = p_org;
  if not found then raise exception 'that payment was not found' using errcode = '22023'; end if;
  if v_method not in ('check', 'cash') then
    raise exception 'only checks and cash can have their deposit undone' using errcode = '22023';
  end if;
  update public.customer_payments set deposit_date = null
   where organization_id = p_org and deposit_date is not null and method in ('check', 'cash')
     and (id = p_id or (v_exp is not null and expected_payment_id = v_exp));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.unmark_payment_deposited(uuid, uuid) from public, anon;
grant execute on function public.unmark_payment_deposited(uuid, uuid) to authenticated;

-- A plan receipt paid by ACH, Zelle, card or other is "deposited" automatically, so that alone no longer
-- blocks undoing the receipt (it would otherwise need an undo-deposit that's now refused). A deposited
-- check or cash part still blocks it, as in #208.
create or replace function public.delete_customer_payment(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_exp uuid;
begin
  perform private.ws_guard(p_org, 'wholesale.receivables.manage');
  select expected_payment_id into v_exp from public.customer_payments where id = p_id and organization_id = p_org;
  -- Lock every part first so a deposit marked at the same moment can't slip past the check.
  if v_exp is not null then
    perform 1 from public.customer_payments where organization_id = p_org and expected_payment_id = v_exp for update;
  end if;
  if v_exp is not null and exists (select 1 from public.customer_payments
                                    where organization_id = p_org and expected_payment_id = v_exp
                                      and deposit_date is not null and method in ('check', 'cash')) then
    raise exception 'this payment is already deposited; undo the deposit first' using errcode = '22023';
  end if;
  delete from public.customer_payments where id = p_id and organization_id = p_org returning expected_payment_id into v_exp;
  if not found then raise exception 'that payment was not found' using errcode = '22023'; end if;
  if v_exp is not null then
    delete from public.customer_payments where organization_id = p_org and expected_payment_id = v_exp;
    update public.expected_payments set status = 'expected', received_on = null where id = v_exp and organization_id = p_org;
  end if;
end $$;
revoke all on function public.delete_customer_payment(uuid, uuid) from public, anon;
grant execute on function public.delete_customer_payment(uuid, uuid) to authenticated;

-- 2. #215 follow-up: a superadmin's demo businesses don't count toward the 5-business limit, so a demo
--    seed that failed partway (left in place, never deleted) can't block making demos for good.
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
  -- A superadmin's own demo businesses don't count toward the limit (#215 follow-up): a demo whose
  -- seed failed partway stays behind (nothing is deleted automatically), so it mustn't use up a slot.
  if (select count(*) from public.organizations
       where created_by = v_user
         and not (is_demo and private.is_platform_admin(array['superadmin']::public.platform_role[]))) >= 5 then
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
