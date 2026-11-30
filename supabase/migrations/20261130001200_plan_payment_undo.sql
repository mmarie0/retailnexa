-- #183: removing one part of a payment received from a payment plan left the expected payment marked
-- received for its full amount while less money was applied. Now removing any part undoes the whole
-- receipt: every part from that expected payment is removed and the expected payment goes back on the
-- schedule, so the money is never in neither place.
create or replace function public.delete_customer_payment(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_exp uuid;
begin
  perform private.ws_guard(p_org, 'wholesale.receivables.manage');
  -- A plan receipt is undone whole, so refuse it if any of its parts is already deposited:
  -- removing money that's in the bank would make the deposit and the receivables disagree.
  select expected_payment_id into v_exp from public.customer_payments where id = p_id and organization_id = p_org;
  -- Lock every part first so a deposit marked at the same moment can't slip past the check.
  if v_exp is not null then
    perform 1 from public.customer_payments where organization_id = p_org and expected_payment_id = v_exp for update;
  end if;
  if v_exp is not null and exists (select 1 from public.customer_payments
                                    where organization_id = p_org and expected_payment_id = v_exp and deposit_date is not null) then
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

-- Undo a deposit: the payment goes back to "not deposited yet". For a plan receipt every part of that
-- receipt is undone together, so the receipt can then be undone in one step.
create or replace function public.unmark_payment_deposited(p_org uuid, p_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare v_exp uuid; n int;
begin
  perform private.ws_guard(p_org, 'wholesale.receivables.manage');
  select expected_payment_id into v_exp from public.customer_payments where id = p_id and organization_id = p_org;
  if not found then raise exception 'that payment was not found' using errcode = '22023'; end if;
  update public.customer_payments set deposit_date = null
   where organization_id = p_org and deposit_date is not null
     and (id = p_id or (v_exp is not null and expected_payment_id = v_exp));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.unmark_payment_deposited(uuid, uuid) from public, anon;
grant execute on function public.unmark_payment_deposited(uuid, uuid) to authenticated;
