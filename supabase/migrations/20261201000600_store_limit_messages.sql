-- =============================================================================
-- Store-limit messages. Confirmed Dec 12, 2026: the $99.99/month plan includes
-- 1 store location, and each additional store location is $49.99/month, added
-- on the billing page (Stripe quantity on STRIPE_PRICE_EXTRA_LOCATION).
-- Same logic and lock as 20261110001900_store_limit_lock: allowed stores are
-- 1 + subscriptions.extra_locations when the subscription includes Retail,
-- otherwise 0. Only the over-limit message changes. A subscription without
-- Retail (an old Wholesale-only price) still cannot add stores.
-- The message has no "$" or "/" so friendlyError() can show it (160-character
-- plain-sentence rule), and no varying number so Arabic can key on the whole
-- sentence. Owner and grants are kept by CREATE OR REPLACE.
-- =============================================================================
create or replace function private.enforce_store_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_has_sub boolean;
  v_allowed int;
  v_active int;
begin
  if new.kind <> 'store' or not new.is_active then return new; end if;
  if tg_op = 'UPDATE' and old.kind = 'store' and old.is_active then return new; end if; -- not increasing

  perform pg_advisory_xact_lock(hashtextextended('store_limit:' || new.organization_id::text, 0));

  select true, case when 'retail' = any (s.products) then 1 + s.extra_locations else 0 end
    into v_has_sub, v_allowed
    from public.subscriptions s where s.organization_id = new.organization_id;
  if v_has_sub is null then return new; end if; -- no plan yet (e.g. first store at signup)

  select count(*) into v_active from public.locations l
   where l.organization_id = new.organization_id and l.kind = 'store' and l.is_active and l.id <> new.id;
  if v_active + 1 > v_allowed then
    if v_allowed = 0 then
      raise exception 'this subscription doesn’t include store locations; contact support to change it' using errcode = '23514';
    end if;
    raise exception 'your plan includes 1 store location; each additional location is 49.99 dollars a month, added on the billing page'
      using errcode = '23514';
  end if;
  return new;
end $$;
