-- #201: reusing a payout idempotency key for a different rep, amount, date or method is refused
-- instead of silently returning the earlier payout. The same submit repeated still returns the original payout.
create or replace function public.record_commission_payout(p_org uuid, p_rep uuid, p_paid_on date, p_amount_cents bigint, p_method text, p_reference text, p_note text, p_idempotency_key uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_owed bigint; v_prev public.commission_payouts;
begin
  perform private.ws_guard(p_org, 'commissions.manage');
  perform private.require_commission_admin(p_org);
  if p_idempotency_key is null then raise exception 'refresh the page and try again' using errcode = '22023'; end if;
  -- Lock the key first (always before the rep lock, so two calls can't deadlock), then one payout at a time per rep,
  -- so two clicks can't both pass the balance check.
  perform pg_advisory_xact_lock(hashtextextended('payout-key:' || p_org::text || ':' || p_idempotency_key::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('payout:' || p_rep::text, 0));
  select * into v_prev from public.commission_payouts where organization_id = p_org and idempotency_key = p_idempotency_key;
  if found then
    -- Same submit again: return the payout it made. A different payout under the same key (#201): refuse, never report success.
    if v_prev.rep_id is distinct from p_rep or v_prev.amount_cents is distinct from p_amount_cents
       or v_prev.paid_on is distinct from p_paid_on or v_prev.method is distinct from p_method then
      raise exception 'this form was already used for another payout; refresh the page and try again' using errcode = '22023';
    end if;
    return v_prev.id;
  end if;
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
revoke all on function public.record_commission_payout(uuid, uuid, date, bigint, text, text, text, uuid) from public, anon;
grant execute on function public.record_commission_payout(uuid, uuid, date, bigint, text, text, text, uuid) to authenticated;
