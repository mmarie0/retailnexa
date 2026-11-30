-- #200: the audit log follows the commission rule (owner decision on #192, Nov 18).
-- Rows written by audit_row_change() for sales_reps, sales_rep_terms and commission_payouts carry rates,
-- contact details, notes and payout amounts. Only a commission admin (the owner, or a member granted
-- commissions.manage) may read them, on top of audit.view. Platform admins keep their existing access.
-- Existing rows are hidden by this policy, not rewritten (audit_logs stays append-only).
create or replace function private.audit_row_visible(p_org uuid, p_target_type text)
returns boolean language sql stable security definer set search_path = '' as $$
  select p_org is not null
     and private.has_permission(p_org, 'audit.view')
     and (coalesce(p_target_type, '') not in ('sales_reps', 'sales_rep_terms', 'commission_payouts')
          or private.commission_admin(p_org))
$$;
revoke all on function private.audit_row_visible(uuid, text) from public, anon;
grant execute on function private.audit_row_visible(uuid, text) to authenticated;

drop policy audit_select on public.audit_logs;
create policy audit_select on public.audit_logs for select to authenticated
  using (private.audit_row_visible(organization_id, target_type) or private.is_platform_admin());
