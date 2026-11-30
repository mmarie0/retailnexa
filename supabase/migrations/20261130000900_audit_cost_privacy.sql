-- PM follow-up on #79 (after #204/#182): audit_logs rows for wholesale items, orders and invoices carry
-- cost_cents, so a member given audit.view without cost permission could read cost there.
-- Rows for those tables that contain cost (every insert and delete, and an update that changed cost)
-- now need private.ws_cost_visible on top of audit.view. Other history (a price or status change)
-- stays visible. Existing rows are hidden by the policy, not rewritten (audit_logs stays append-only).
-- Builds on 0800 (#209): same 4-argument helper; commission rules unchanged.
create or replace function private.audit_row_visible(p_org uuid, p_target_type text, p_target_id text, p_meta jsonb)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_own uuid;
begin
  if p_org is null then return false; end if;
  if coalesce(p_target_type, '') not in ('sales_reps', 'sales_rep_terms', 'commission_payouts') then
    if not private.has_permission(p_org, 'audit.view') then return false; end if;
    if p_target_type in ('items', 'sales_orders', 'customer_invoices')
       and (coalesce(p_meta -> 'row', '{}') ? 'cost_cents' or coalesce(p_meta -> 'old', '{}') ? 'cost_cents'
            or coalesce(p_meta -> 'changes', '{}') ? 'cost_cents') then
      return private.ws_cost_visible(p_org);
    end if;
    return true;
  end if;
  if private.commission_admin(p_org) and private.has_permission(p_org, 'audit.view') then return true; end if;
  if p_target_type = 'sales_reps' then return false; end if;
  v_own := private.own_rep(p_org);
  return v_own is not null and private.audit_commission_rep(p_org, p_target_type, p_target_id, p_meta) = v_own;
end $$;
