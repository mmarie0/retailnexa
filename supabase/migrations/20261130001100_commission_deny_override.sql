-- #211: after #209, an explicit "View commissions" deny override set on the Team page no longer hid a
-- linked rep's own commission. The owner keeps that control: own_rep() also requires that the member has
-- no commissions.view deny override. Everything that scopes a rep to their own data goes through own_rep()
-- (commission RPCs, RLS on terms and payouts, my_permissions, own audit rows), so this one change covers it.
-- (This fix was pushed to #209's branch after #209 had already been merged, so it ships here instead.)
create or replace function private.own_rep(p_org uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.id from public.sales_reps r
   where r.organization_id = p_org and r.user_id = auth.uid() and r.is_active and private.is_org_member(p_org)
     and not exists (select 1 from public.member_permission_overrides o join public.memberships m on m.id = o.membership_id
                      where m.organization_id = p_org and m.user_id = auth.uid() and o.permission = 'commissions.view' and not o.granted)
$$;
