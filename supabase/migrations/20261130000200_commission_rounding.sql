-- =============================================================================
-- #195: "as paid" commission rounded each payment on its own, so the payments
-- could add up to a cent or two more or less than the invoice's commission.
-- Each payment now earns the difference between the rounded commission on
-- everything paid so far and on everything paid before it. Rounding never
-- piles up: once an invoice is fully paid, its payments add up exactly to the
-- invoice-level commission. Sales and profit shares use the same method.
-- Terms are unchanged: those in effect on the invoice date.
-- =============================================================================
create or replace function private.commission_events(p_org uuid, p_to date)
returns table (rep_id uuid, invoice_id uuid, on_date date, sales_cents bigint, profit_cents bigint, earned_cents bigint)
language sql stable security definer set search_path = '' as $$
  with inv as (
    select i.id, i.rep_id, i.invoice_date, i.total_cents, i.subtotal_cents - i.discount_cents as sales, i.subtotal_cents - i.discount_cents - i.cost_cents as profit,
           t.rate_pct, t.basis, t.earn_on
      from public.customer_invoices i
      cross join lateral (select st.rate_pct, st.basis, st.earn_on from public.sales_rep_terms st
                           where st.rep_id = i.rep_id and st.effective_from <= i.invoice_date order by st.effective_from desc limit 1) t
     where i.organization_id = p_org and i.voided_at is null and i.rep_id is not null and i.invoice_date <= p_to),
  -- Running total paid on each invoice, in a fixed order (all payments, so earlier
  -- payments outside the date range still count toward "paid before").
  paid as (
    select inv.*, p.paid_on,
           sum(p.amount_cents) over w as cum,
           sum(p.amount_cents) over w - p.amount_cents as prev
      from inv join public.customer_payments p on p.invoice_id = inv.id
     where inv.earn_on = 'paid' and inv.total_cents > 0
    window w as (partition by inv.id order by p.paid_on, p.created_at, p.id rows between unbounded preceding and current row))
  -- When invoiced: the whole invoice on its date.
  select inv.rep_id, inv.id, inv.invoice_date, inv.sales, inv.profit,
         round((case inv.basis when 'sales' then inv.sales else inv.profit end) * inv.rate_pct / 100)::bigint
    from inv where inv.earn_on = 'invoiced'
  union all
  -- As paid: rounded share of everything paid so far, less the rounded share paid before.
  select paid.rep_id, paid.id, paid.paid_on,
         (round(paid.sales::numeric * paid.cum / paid.total_cents) - round(paid.sales::numeric * paid.prev / paid.total_cents))::bigint,
         (round(paid.profit::numeric * paid.cum / paid.total_cents) - round(paid.profit::numeric * paid.prev / paid.total_cents))::bigint,
         (round((case paid.basis when 'sales' then paid.sales else paid.profit end)::numeric * paid.cum / paid.total_cents * paid.rate_pct / 100)
          - round((case paid.basis when 'sales' then paid.sales else paid.profit end)::numeric * paid.prev / paid.total_cents * paid.rate_pct / 100))::bigint
    from paid
   where paid.paid_on <= p_to
$$;
revoke all on function private.commission_events(uuid, date) from public, anon, authenticated;
