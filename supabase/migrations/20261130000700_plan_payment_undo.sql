-- #183: removing one part of a payment received from a payment plan left the expected payment marked
-- received for its full amount while less money was applied. Now removing any part undoes the whole
-- receipt: every part from that expected payment is removed and the expected payment goes back on the
-- schedule, so the money is never in neither place.
create or replace function public.delete_customer_payment(p_org uuid, p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_exp uuid;
begin
  perform private.ws_guard(p_org, 'wholesale.receivables.manage');
  delete from public.customer_payments where id = p_id and organization_id = p_org returning expected_payment_id into v_exp;
  if not found then raise exception 'that payment was not found' using errcode = '22023'; end if;
  if v_exp is not null then
    delete from public.customer_payments where organization_id = p_org and expected_payment_id = v_exp;
    update public.expected_payments set status = 'expected', received_on = null where id = v_exp and organization_id = p_org;
  end if;
end $$;
revoke all on function public.delete_customer_payment(uuid, uuid) from public, anon;
grant execute on function public.delete_customer_payment(uuid, uuid) to authenticated;
