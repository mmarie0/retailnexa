-- #182 / #202: item and order cost are readable only by people allowed to see cost.
-- Before: grant select (all columns) + row-level policies let sales reps (inventory.view, wholesale.orders.view)
-- read items.cost_cents, sales_orders.cost_cents and sales_order_lines.cost_cents straight from the API.
-- Now: cost columns are not granted to authenticated; cost comes from item_costs() / order_costs(), which return
-- rows only to callers with catalog manage, inventory manage, profit view or receivables view.
-- New columns on these tables must be added to the column grants below (or a later migration).
create or replace function private.ws_cost_visible(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.ws_can(p_org, array['wholesale.catalog.manage', 'inventory.manage', 'profit.view', 'wholesale.receivables.view'])
$$;
revoke all on function private.ws_cost_visible(uuid) from public, anon;
grant execute on function private.ws_cost_visible(uuid) to authenticated;

revoke select on public.items, public.sales_orders, public.sales_order_lines from authenticated;
grant select (id, organization_id, name, sku, upc, brand, category, subcategory, vendor, bin, unit, price_cents, case_pack,
              reorder_at, reorder_qty, qty, is_active, image_path, sort_order, created_by, created_at, updated_at)
  on public.items to authenticated;
grant select (id, organization_id, kind, number, customer_id, order_date, need_by, valid_until, customer_po, status,
              discount_cents, shipping_cents, tax_rate, subtotal_cents, tax_cents, total_cents, notes, invoice_id, rep_id,
              created_by, created_at, updated_at)
  on public.sales_orders to authenticated;
grant select (id, organization_id, order_id, line_no, item_id, sku, name, qty, price_cents, picked)
  on public.sales_order_lines to authenticated;

-- Item cost for people who may see it; nobody else gets rows.
create or replace function public.item_costs(p_org uuid)
returns table (id uuid, cost_cents bigint) language sql stable security definer set search_path = '' as $$
  select i.id, i.cost_cents::bigint from public.items i
   where i.organization_id = p_org and private.ws_cost_visible(p_org)
$$;
-- Order cost (header) for people who may see it.
create or replace function public.order_costs(p_org uuid)
returns table (id uuid, cost_cents bigint) language sql stable security definer set search_path = '' as $$
  select o.id, o.cost_cents::bigint from public.sales_orders o
   where o.organization_id = p_org and private.ws_cost_visible(p_org)
$$;
revoke all on function public.item_costs(uuid), public.order_costs(uuid) from public, anon;
grant execute on function public.item_costs(uuid), public.order_costs(uuid) to authenticated;
