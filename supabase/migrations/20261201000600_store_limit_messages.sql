-- =============================================================================
-- #241 audit L2: the store-limit messages pointed to a billing-page action that
-- no longer exists ("add it / add locations on the billing page first"). The one
-- plan includes up to 50 stores and Stripe's portal can't add more, so the
-- messages now say what the person can do. Same logic as
-- 20261110001900_store_limit_lock; only the two messages change. The messages
-- have no numbers, so the Arabic can key on them (src/lib/i18n/ar.ts).
-- Owner/grants are kept by CREATE OR REPLACE.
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
    raise exception 'you’ve used all the store locations your plan includes; deactivate one you no longer use, or contact support'
      using errcode = '23514';
  end if;
  return new;
end $$;
