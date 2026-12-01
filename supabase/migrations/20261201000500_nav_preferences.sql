-- #231: the desktop side menu's section order, saved per person and per business.
-- Additive only: one table, its policies and grants. No new functions.
--
-- It holds only an order of menu section keys. It never decides what a person can see: the app
-- filters sections by permission first and every page still checks permissions on the server.
-- A person can read and write only their own rows, and only for a business they're an active
-- member of. Rows go with the person or the business (on delete cascade).

create table public.nav_preferences (
  user_id uuid not null references auth.users(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  area_order text[] not null
    check (cardinality(area_order) between 1 and 20
      and array_to_string(area_order, ',') ~ '^[a-z][a-z-]{0,23}(,[a-z][a-z-]{0,23})*$'
      -- Same count after a split, so no key carries a comma and none is null.
      and cardinality(string_to_array(array_to_string(area_order, ','), ',')) = cardinality(area_order)),
  updated_at timestamptz not null default now(),
  primary key (user_id, organization_id)
);
create index nav_preferences_organization_id_idx on public.nav_preferences (organization_id);
create trigger nav_preferences_updated_at before update on public.nav_preferences
  for each row execute function private.set_updated_at();

alter table public.nav_preferences enable row level security;
revoke all on public.nav_preferences from public, anon, authenticated;
grant select, insert, update, delete on public.nav_preferences to authenticated;
grant all on public.nav_preferences to service_role;

create policy nav_preferences_select on public.nav_preferences for select to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(organization_id));
create policy nav_preferences_insert on public.nav_preferences for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_org_member(organization_id));
create policy nav_preferences_update on public.nav_preferences for update to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(organization_id))
  with check (user_id = (select auth.uid()) and private.is_org_member(organization_id));
create policy nav_preferences_delete on public.nav_preferences for delete to authenticated
  using (user_id = (select auth.uid()) and private.is_org_member(organization_id));
