-- =============================================================================
-- #241 audit Low L2: with one plan (up to 50 store locations included, no
-- per-location charge) there is no "add locations on the billing page" option
-- any more, so the limit message now says what a business can do instead:
-- turn off a store it no longer uses. Wording only: the limit logic, the
-- advisory lock and the Retail-plan rule are unchanged from
-- 20261110001900_store_limit_lock.sql. A Wholesale-only plan still needs
-- Retail added (on the same billing page, at the same price) for stores.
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
      raise exception 'store locations need the Retail plan; add it on the billing page first' using errcode = '23514';
    end if;
    raise exception 'your plan includes up to % store locations; turn off one you no longer use before adding another', v_allowed
      using errcode = '23514';
  end if;
  return new;
end $$;
