-- =============================================================================
-- Commission follow-up for launch (#192, #193, #194, profit hidden from reps).
--
-- Who sees commission (owner decision, Nov 18):
-- * The account owner sees every rep's commission, rate, terms and payouts.
-- * Each sales rep sees only their own, and never profit or cost.
-- * Managers, admins, accountants and viewers see none, unless the owner
--   grants them commissions.manage on the Team page (a member override).
--   Rep names stay readable for order entry; money and rates don't.
-- #193: inactive reps get no credit on new orders or invoices.
-- #194: payouts can't repeat (idempotency key) or exceed what's owed.
-- =============================================================================

-- Role defaults: commissions belong to the owner (and to a rep, for their own).
delete from public.role_permissions where permission in ('commissions.view', 'commissions.manage') and role in ('admin', 'manager', 'accountant', 'employee', 'viewer');

-- Full commission access: the owner, or a member the owner granted commissions.manage.
create or replace function private.commission_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.has_permission(p_org, 'commissions.manage')
$$;
create or replace function private.require_commission_admin(p_org uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.commission_admin(p_org) then raise exception 'permission denied' using errcode = '42501'; end if;
end $$;
-- Who may see rep names (to pick a rep on an order or customer); no money or rates.
create or replace function private.rep_names_visible(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.ws_can(p_org, array['commissions.manage', 'wholesale.orders.view', 'wholesale.customers.manage', 'wholesale.receivables.view'])
$$;
revoke all on function private.commission_admin(uuid), private.rep_names_visible(uuid) from public, anon;
grant execute on function private.commission_admin(uuid), private.rep_names_visible(uuid) to authenticated;
revoke all on function private.require_commission_admin(uuid) from public, anon, authenticated;

-- Old helper now means full access only (kept for anything still calling it).
create or replace function private.rep_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.commission_admin(p_org)
$$;

-- sales_reps: names for order entry; rates, contact details and notes only through sales_rep_details().
revoke select on public.sales_reps from authenticated;
grant select (id, organization_id, name, is_active, user_id, created_at, updated_at) on public.sales_reps to authenticated;
drop policy sales_reps_select on public.sales_reps;
create policy sales_reps_select on public.sales_reps for select to authenticated
  using (private.rep_names_visible(organization_id) or id = private.own_rep(organization_id));
drop policy sales_rep_terms_select on public.sales_rep_terms;
create policy sales_rep_terms_select on public.sales_rep_terms for select to authenticated
  using (private.commission_admin(organization_id) or rep_id = private.own_rep(organization_id));
drop policy commission_payouts_select on public.commission_payouts;
create policy commission_payouts_select on public.commission_payouts for select to authenticated
  using (private.commission_admin(organization_id) or rep_id = private.own_rep(organization_id));

-- Rep records with terms: everyone for commission admins, your own for a rep, nothing for anyone else.
create or replace function public.sales_rep_details(p_org uuid)
returns table (id uuid, name text, email text, phone text, user_id uuid, rate_pct numeric, basis text, earn_on text,
               monthly_target_cents bigint, is_active boolean, notes text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.email, r.phone, r.user_id, r.rate_pct, r.basis, r.earn_on, r.monthly_target_cents, r.is_active,
         case when private.commission_admin(p_org) then r.notes end
    from public.sales_reps r
   where r.organization_id = p_org and (private.commission_admin(p_org) or r.id = private.own_rep(p_org))
   order by r.name
$$;

-- #193: only active reps get credit by default.
create or replace function private.ws_default_rep()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.rep_id is null then
    if tg_table_name = 'sales_orders' then
      new.rep_id := coalesce(
        (select r.id from public.sales_reps r where r.organization_id = new.organization_id and r.user_id = auth.uid() and r.is_active),
        (select c.rep_id from public.customers c join public.sales_reps r on r.id = c.rep_id where c.id = new.customer_id and r.is_active));
    else
      new.rep_id := coalesce(
        (select o.rep_id from public.sales_orders o join public.sales_reps r on r.id = o.rep_id where o.id = new.order_id and r.is_active),
        (select c.rep_id from public.customers c join public.sales_reps r on r.id = c.rep_id where c.id = new.customer_id and r.is_active));
    end if;
  end if;
  return new;
end $$;

-- Rep terms and payouts: commission admins only.
create or replace function public.save_sales_rep(p_org uuid, p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_user uuid := nullif(p ->> 'user_id', '')::uuid; v_rate numeric := coalesce(nullif(p ->> 'rate_pct', '')::numeric, 0); v_old public.sales_reps;
begin
  perform private.ws_guard(p_org, 'commissions.manage');
  perform private.require_commission_admin(p_org);
  if nullif(btrim(p ->> 'name'), '') is null or char_length(btrim(p ->> 'name')) > 120 then raise exception 'enter the rep''s name' using errcode = '22023'; end if;
  if v_rate < 0 or v_rate > 100 then raise exception 'the rate is 0 to 100 percent' using errcode = '22023'; end if;
  if coalesce(p ->> 'basis', 'sales') not in ('sales', 'profit') or coalesce(p ->> 'earn_on', 'paid') not in ('invoiced', 'paid') then
    raise exception 'pick what the rate is on and when it''s earned' using errcode = '22023';
  end if;
  if v_user is not null and not exists (select 1 from public.memberships m where m.organization_id = p_org and m.user_id = v_user and m.status = 'active') then
    raise exception 'that login isn''t on your team' using errcode = '22023';
  end if;
  if v_user is not null and exists (select 1 from public.sales_reps where organization_id = p_org and user_id = v_user and id is distinct from p_id) then
    raise exception 'that login is already linked to another rep' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.sales_reps (organization_id, name, email, phone, user_id, rate_pct, basis, earn_on, monthly_target_cents, is_active, notes, created_by)
    values (p_org, btrim(left(p ->> 'name', 120)), nullif(btrim(left(p ->> 'email', 200)), ''), nullif(btrim(left(p ->> 'phone', 40)), ''), v_user, round(v_rate, 2),
            coalesce(p ->> 'basis', 'sales'), coalesce(p ->> 'earn_on', 'paid'), nullif(p ->> 'monthly_target_cents', '')::bigint, coalesce((p ->> 'active')::boolean, true),
            nullif(btrim(left(p ->> 'notes', 1000)), ''), auth.uid())
    returning id into v_id;
    -- A new rep's first terms cover everything credited to them, including older orders.
    insert into public.sales_rep_terms (organization_id, rep_id, effective_from, rate_pct, basis, earn_on, created_by)
    values (p_org, v_id, '2000-01-01', round(v_rate, 2), coalesce(p ->> 'basis', 'sales'), coalesce(p ->> 'earn_on', 'paid'), auth.uid());
    return v_id;
  end if;
  select * into v_old from public.sales_reps where id = p_id and organization_id = p_org for update;
  if not found then raise exception 'that rep was not found' using errcode = '22023'; end if;
  update public.sales_reps set name = btrim(left(p ->> 'name', 120)), email = nullif(btrim(left(p ->> 'email', 200)), ''), phone = nullif(btrim(left(p ->> 'phone', 40)), ''),
         user_id = v_user, rate_pct = round(v_rate, 2), basis = coalesce(p ->> 'basis', 'sales'), earn_on = coalesce(p ->> 'earn_on', 'paid'),
         monthly_target_cents = nullif(p ->> 'monthly_target_cents', '')::bigint, is_active = coalesce((p ->> 'active')::boolean, true), notes = nullif(btrim(left(p ->> 'notes', 1000)), '')
   where id = p_id and organization_id = p_org;
  -- New terms take effect today: invoices dated today or later use them; earlier ones keep the old terms.
  if (v_old.rate_pct, v_old.basis, v_old.earn_on) is distinct from (round(v_rate, 2), coalesce(p ->> 'basis', 'sales'), coalesce(p ->> 'earn_on', 'paid')) then
    insert into public.sales_rep_terms (organization_id, rep_id, effective_from, rate_pct, basis, earn_on, created_by)
    values (p_org, p_id, private.org_today(p_org), round(v_rate, 2), coalesce(p ->> 'basis', 'sales'), coalesce(p ->> 'earn_on', 'paid'), auth.uid())
    on conflict (rep_id, effective_from) do update set rate_pct = excluded.rate_pct, basis = excluded.basis, earn_on = excluded.earn_on, created_by = excluded.created_by, created_at = now();
  end if;
  return p_id;
end $$;

create or replace function public.void_commission_payout(p_org uuid, p_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.ws_guard(p_org, 'commissions.manage');
  perform private.require_commission_admin(p_org);
  if nullif(btrim(p_reason), '') is null then raise exception 'say why it''s being voided' using errcode = '22023'; end if;
  update public.commission_payouts set voided_at = now(), void_reason = btrim(left(p_reason, 200))
   where id = p_id and organization_id = p_org and voided_at is null;
  if not found then raise exception 'that payout was not found or is already void' using errcode = '22023'; end if;
end $$;

-- What a rep is owed right now: everything earned to date, less payouts not voided.
create or replace function private.rep_balance(p_org uuid, p_rep uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(e.earned_cents) from private.commission_events(p_org, private.org_today(p_org)) e where e.rep_id = p_rep), 0)::bigint
       - coalesce((select sum(c.amount_cents) from public.commission_payouts c where c.organization_id = p_org and c.rep_id = p_rep and c.voided_at is null), 0)::bigint
$$;
revoke all on function private.rep_balance(uuid, uuid) from public, anon, authenticated;

-- #194: one row per submit (idempotency key) and never more than the rep is owed.
alter table public.commission_payouts add column idempotency_key uuid;
create unique index commission_payouts_idem_uidx on public.commission_payouts (organization_id, idempotency_key) where idempotency_key is not null;

drop function public.record_commission_payout(uuid, uuid, date, bigint, text, text, text);
create or replace function public.record_commission_payout(p_org uuid, p_rep uuid, p_paid_on date, p_amount_cents bigint, p_method text, p_reference text, p_note text, p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_owed bigint;
begin
  perform private.ws_guard(p_org, 'commissions.manage');
  perform private.require_commission_admin(p_org);
  if p_idempotency_key is null then raise exception 'refresh the page and try again' using errcode = '22023'; end if;
  -- One payout at a time per rep, so two clicks can't both pass the balance check.
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_rep::text, 0));
  select id into v_id from public.commission_payouts where organization_id = p_org and idempotency_key = p_idempotency_key;
  if found then return v_id; end if;
  if not exists (select 1 from public.sales_reps where id = p_rep and organization_id = p_org) then raise exception 'pick the rep' using errcode = '22023'; end if;
  if p_paid_on is null or p_paid_on > private.org_today(p_org) or p_paid_on < '2000-01-01' then raise exception 'enter the day you paid, not in the future' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents < 1 or p_amount_cents > 100000000000 then raise exception 'enter the amount paid' using errcode = '22023'; end if;
  if coalesce(p_method, '') not in ('check', 'cash', 'ach', 'zelle', 'payroll', 'other') then raise exception 'pick how you paid' using errcode = '22023'; end if;
  v_owed := private.rep_balance(p_org, p_rep);
  if p_amount_cents > v_owed then
    raise exception 'that is more than this rep is owed (%)', to_char(greatest(v_owed, 0) / 100.0, 'FM$999,999,990.00') using errcode = '22023';
  end if;
  insert into public.commission_payouts (organization_id, rep_id, paid_on, amount_cents, method, reference, note, idempotency_key, created_by)
  values (p_org, p_rep, p_paid_on, p_amount_cents, p_method, nullif(btrim(left(p_reference, 60)), ''), nullif(btrim(left(p_note, 300)), ''), p_idempotency_key, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Summary: everyone for commission admins; a rep gets their own row with no profit figure.
create or replace function public.rep_commission_summary(p_org uuid, p_from date, p_to date)
returns table (rep_id uuid, name text, is_active boolean, rate_pct numeric, basis text, earn_on text, monthly_target_cents bigint,
               invoiced_sales_cents bigint, invoiced_profit_cents bigint, earned_cents bigint, paid_out_cents bigint,
               earned_to_date_cents bigint, paid_to_date_cents bigint, balance_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_own uuid := private.own_rep(p_org); v_all boolean := private.commission_admin(p_org);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then raise exception 'pick a date range' using errcode = '22023'; end if;
  if not v_all and v_own is null then return; end if;
  return query
  with ev as (select * from private.commission_events(p_org, p_to)),
       inv as (select i.rep_id, sum(i.subtotal_cents - i.discount_cents)::bigint as s, sum(i.subtotal_cents - i.discount_cents - i.cost_cents)::bigint as gp
                 from public.customer_invoices i where i.organization_id = p_org and i.voided_at is null and i.invoice_date between p_from and p_to group by 1),
       po as (select c.rep_id, coalesce(sum(c.amount_cents) filter (where c.paid_on between p_from and p_to), 0)::bigint as period, coalesce(sum(c.amount_cents), 0)::bigint as total
                from public.commission_payouts c where c.organization_id = p_org and c.voided_at is null and c.paid_on <= p_to group by 1)
  select r.id, r.name, r.is_active, r.rate_pct, r.basis, r.earn_on, r.monthly_target_cents,
         coalesce(inv.s, 0), case when v_all then coalesce(inv.gp, 0) end,
         coalesce((select sum(e.earned_cents) from ev e where e.rep_id = r.id and e.on_date between p_from and p_to), 0)::bigint,
         coalesce(po.period, 0),
         coalesce((select sum(e.earned_cents) from ev e where e.rep_id = r.id), 0)::bigint,
         coalesce(po.total, 0),
         coalesce((select sum(e.earned_cents) from ev e where e.rep_id = r.id), 0)::bigint - coalesce(po.total, 0)
    from public.sales_reps r
    left join inv on inv.rep_id = r.id
    left join po on po.rep_id = r.id
   where r.organization_id = p_org and (v_all or r.id = v_own)
   order by r.is_active desc, r.name;
end $$;

-- Lines: commission admins for any rep; a rep for their own, with no profit figure.
create or replace function public.rep_commission_lines(p_org uuid, p_rep uuid, p_from date, p_to date)
returns table (invoice_id uuid, number text, customer text, on_date date, sales_cents bigint, profit_cents bigint, earned_cents bigint)
language plpgsql stable security definer set search_path = '' as $$
declare v_all boolean := private.commission_admin(p_org);
begin
  if not v_all and private.own_rep(p_org) is distinct from p_rep then return; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 3660 then raise exception 'pick a date range' using errcode = '22023'; end if;
  return query
  select e.invoice_id, i.number, c.name, e.on_date, e.sales_cents, case when v_all then e.profit_cents end, e.earned_cents
    from private.commission_events(p_org, p_to) e
    join public.customer_invoices i on i.id = e.invoice_id
    join public.customers c on c.id = i.customer_id
   where e.rep_id = p_rep and e.on_date between p_from and p_to
   order by e.on_date, i.number
   limit 2000;
end $$;

revoke all on function public.sales_rep_details(uuid), public.record_commission_payout(uuid, uuid, date, bigint, text, text, text, uuid) from public, anon;
grant execute on function public.sales_rep_details(uuid), public.record_commission_payout(uuid, uuid, date, bigint, text, text, text, uuid) to authenticated;
