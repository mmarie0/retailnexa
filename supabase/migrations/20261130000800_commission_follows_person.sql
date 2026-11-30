-- Commission follows the person, not the team role (PM, #79).
-- 1. Anyone linked to an active sales-rep record sees their own commission, rate and payouts,
--    whatever their role (a manager who also sells, for example). Before, own_rep() also required
--    commissions.view, which only the sales_rep role has by default. An explicit deny override of
--    commissions.view for that member still turns it off (#211).
-- 2. A rep can read the audit history of their own rep terms and payouts. Rows for sales_reps stay
--    commission-admin only: they carry the owner's private notes, which a rep can't see anywhere else.
-- Nobody gains access to anyone else's commission.

-- The owner keeps control: an explicit "View commissions" deny on the Team page (#211) still turns it off.
create or replace function private.own_rep(p_org uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.sales_reps r
   where r.organization_id = p_org and r.user_id = auth.uid() and r.is_active and private.is_org_member(p_org)
     and not exists (select 1 from public.member_permission_overrides o join public.memberships m on m.id = o.membership_id
                      where m.organization_id = p_org and m.user_id = auth.uid() and o.permission = 'commissions.view' and not o.granted)
$$;

-- The app shows the Commissions and Sales reps pages to anyone holding commissions.view, so a person
-- with their own rep record gets it here (their data is still limited to their own by the RPCs and RLS).
create or replace function public.my_permissions(p_org uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(p.key order by p.key), '{}')
  from public.permissions p
  where private.has_permission(p_org, p.key)
     or (p.key = 'commissions.view' and private.own_rep(p_org) is not null)
$$;

-- The rep a commission audit row belongs to (terms and payouts only). Looks the row up by its id,
-- falling back to the rep_id recorded in the row itself (for a deleted terms row).
create or replace function private.audit_commission_rep(p_org uuid, p_target_type text, p_target_id text, p_meta jsonb)
returns uuid language sql stable security definer set search_path = '' as $$
  select case
    when p_target_id is null or p_target_id !~ '^[0-9a-fA-F-]{36}$' then null
    when p_target_type = 'sales_rep_terms' then coalesce(
      (select t.rep_id from public.sales_rep_terms t where t.id = p_target_id::uuid and t.organization_id = p_org),
      nullif(coalesce(p_meta -> 'row', p_meta -> 'old') ->> 'rep_id', '')::uuid)
    when p_target_type = 'commission_payouts' then coalesce(
      (select c.rep_id from public.commission_payouts c where c.id = p_target_id::uuid and c.organization_id = p_org),
      nullif(coalesce(p_meta -> 'row', p_meta -> 'old') ->> 'rep_id', '')::uuid)
  end
$$;

create or replace function private.audit_row_visible(p_org uuid, p_target_type text, p_target_id text, p_meta jsonb)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_own uuid;
begin
  if p_org is null then return false; end if;
  if coalesce(p_target_type, '') not in ('sales_reps', 'sales_rep_terms', 'commission_payouts') then
    return private.has_permission(p_org, 'audit.view');
  end if;
  if private.commission_admin(p_org) and private.has_permission(p_org, 'audit.view') then return true; end if;
  if p_target_type = 'sales_reps' then return false; end if;
  v_own := private.own_rep(p_org);
  return v_own is not null and private.audit_commission_rep(p_org, p_target_type, p_target_id, p_meta) = v_own;
end $$;
revoke all on function private.audit_commission_rep(uuid, text, text, jsonb), private.audit_row_visible(uuid, text, text, jsonb) from public, anon;
grant execute on function private.audit_commission_rep(uuid, text, text, jsonb), private.audit_row_visible(uuid, text, text, jsonb) to authenticated;

drop policy audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select to authenticated
  using (private.audit_row_visible(organization_id, target_type, target_id, metadata) or private.is_platform_admin());
drop function private.audit_row_visible(uuid, text);
