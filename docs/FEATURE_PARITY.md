# Feature parity: the owner's live app → RetailNexa

**Source of truth:** the owner's list from a read-only walkthrough of the live app, posted by the PM in #79 (comment 6774289287, Nov 10, 2026). It replaces the earlier list built from the older RetailOS spec. Issues #81–#92 came from that older list and are closed as superseded (#97).

**Update this file in every parity PR.** For each row the PR completes, change Status and Evidence so the Auditor can check them against the code.

**Status:**
- **Built** (or **Present**) = every item listed in the row exists. A substitute counts only after the owner accepts it.
- **Partial** = some of it exists.
- **Missing** = not built.

Checked against `main` @ `3218db6` (Nov 30, 2026). Rows 1, 7 and 14 were re-checked for #136; the other rows were last checked at `417f298` (after #127 and #132) plus the follow-up PR for #133–#137.

## Excluded by the owner (don't build)
- **Cash & safe tracking:** weekly cash summary, payouts, into/out of safe, weekly note, and the cash tiles.
- **The Ask-a-question AI box.**
- **AI/OCR reading of invoices and screenshots** stays off until the owner approves, because it costs money.

## Owner decisions pending (the PM takes these to the owner)
- **P1:** Retail price, $129.99 now vs $149.99 in the old app.
- **P3:** trial, 7 days now vs 30 days / up to 2 stores with a card at first sign-in after approval.
- **#15 follow-up:** a business on a billing waiver isn't store-capped. After it subscribes, stores above its plan stay active and the Locations page warns. Nothing is switched off automatically.

## The owner's 16 items, in build order

| # | Feature | Status | Evidence / what's missing | Tracking |
|---|---|---|---|---|
| 1 | Bills due calendar + budget: month view due calendar, monthly bills budget, Orders vs Bills filter, bills this month on Overview | Built (batch A) | `/app/bills` is the Due view: month bar, All/Orders/Bills, Left-to-pay block with budget meter, Set budget (`bill_budgets`, `set_bill_budget`, bills.approve), first 15 days of next month, calendar with day panel, list with paid check box, six-month forecast. Recurring bills not created yet are projected. Orders vs Bills: a vendor's own "Put under" setting wins; otherwise recurring bills and bill-like vendor names (rent, power, insurance…) are Bills and everything else is an Order, the same rule as the live app. The budget is business-wide, so store-limited members see their stores' bills without a budget (#135). "Bills this month" card on Overview. The old list is `/app/bills/list`. Not copied: budget from last year's bank spending, calendar-screenshot import (AI), CSV export of the month. | #101 |
| 2 | Staff: employees, schedule, payroll, paystubs, labor % | Built (batch B) | `/app/staff` Employees: current/former, pay type and rate, employer taxes %, tax type, paid by, regular weekly schedule, weekly/monthly payroll and labor % tiles (pay visible with payroll.view only). `/app/staff/schedule`: week grid, change one week (incl. clock-in/out), back to regular, copy last week, print, schedule cost. `/app/staff/payroll`: rules (paid lunch, overtime after N hrs at ×, pay week start, weekly/2-weekly, labor target), month tiles, new pay run suggested from the schedule with weekly overtime and employer tax, advances taken back, void. `/app/staff/stubs`: printable paystubs per run with business header, cash/check/ACH filter, with/without employer taxes. `/app/staff/labor`: labor % vs target, by weekday and every day, sales per labor hour. Not copied: merge employees, import old payroll (screenshots/PDFs need AI), payroll CSV export, timeline day view. Pay runs are records only; posting payroll to the books comes later. | #102 |
| 3 | Sales history: monthly roll-up, multi-year, bulk import + add month, date-range lookup, year compare, CSV | Built (batch C) | `/app/sales/history` (Sales → Months & history): month table with Sales, Gross, Tax, Cash, Card, Cash %, Card %, Store card, Points, Transactions, Average sale and vs last year; years side by side; this year vs the same months last year; CSV download. **Monthly sales report** (owner: RetailNexa isn’t a POS): upload the POS month-end report (CSV/Excel) or type a month; it carries transactions, store card and points and replaces that store’s daily roll-up for the month (`sales_months`, `save_sales_month`). `/app/sales` has a date-range lookup with the range total. | #103 |
| 4 | Profit partners: split %, distributions ledger, pay out, profit calculator, investor PDF, bulk import | Built (batch D) | Sales → Profit (`/app/profit`): profit by month with the owner's formula (sales + tax ± location balances − bills − payroll; this month on pace), year total, average and pace, manual months and bulk CSV import (`profit_months`). `/app/profit/partners`: partners and split % (`partners`, `save_partners`), distributions split by % with exact cents (`distributions`, `distribution_shares`, `create_distribution`), partial payments per partner (`distribution_payments`), this year and all time. `/app/profit/calculator`: cash you can take (safe + bank − max(reserve, bills due 1st–15th next month) − unpaid this month − payroll not run − owed to stores). `/app/profit/report`: printable year report or one partner's statement (print or save as PDF). Read: profit.view + sees every store; change: owners and admins (org.manage). Records only. Not copied: waterfall chart, check-split helper, partner sub-groups. | #104 |
| 5 | Invoices: upload to a private bucket, list by month with search, Needs review filter | Built | `/app/bills/invoices` (Bills → Invoices): photos (JPEG, PNG, WebP, HEIC) and PDFs up to 10 MB go straight from the browser to the private `invoices` bucket. The database only lets a user write to the path of their own pending upload; files open through 10-minute signed links that need invoices.view and access to the store. Listed by month, with search (vendor, invoice #, file name, note), a Needs review filter and count, review (vendor, #, date, amount, linked bill, note), and "Not an invoice" (hidden, file kept). Not copied: reading invoices with AI (AI is off), the live app's per-line items. | #105 |
| 6 | Location balances between stores: owed to me / I owe, month-end check, mark collected, filters | Built (batch D) | Bills → More → Location balances (`/app/bills/balances`): they owe me / I owe them with line items, paid-by date, the month it counts in for profit, partial payments (cash, check, ACH, Zelle, card, offset), mark collected, month-end check (Due / Done / Left both ways), filters, CSV export. Store-scoped (bills.view + store access; bills.create to enter; bills.pay for payments). Feeds Profit and the calculator. Not copied: photo reader (AI), automatic offsets between two stores. | #106 |
| 7 | Vendors page: search, sorts, next due / payment method / total spend per card, vendor calendar | Partial | `/app/vendors`: You owe / Past due / Total spend tiles, search, sorts (Amount owed, Overdue first, Next due, Total spend, A–Z), per-card owed, past due or next due, payment method (`vendors.pay_method`), Orders/Bills setting (`vendors.kind`), total spend. Vendor calendar = "Calendar (.ics)": what's due for the next six months as a calendar file, as the live app's Calendar button does (`/app/vendors/calendar`). Not copied: bulk edit, merge and statement aliases. **Why Partial (#136):** there is no vendor calendar view inside the app. What exists is the `.ics` file above, the Bills due calendar (row 1, due dates only, no visits) and the rep schedule (row 14, a weekday list). The owner hasn't confirmed that these replace a vendor calendar; that is for the PM and the owner to decide. | #107 |
| 8 | Overview: date filters, quick actions, projected profit, spend vs last year, 12-month trend, custom tiles | Built (batch C2) | `/app`: date ranges (Month, This week, Last week, Last 30 days, This year, Last year, Custom) show net sales, daily average, payroll, bills due and profit for the dates, each vs last year's same weekdays (up to 62 days) or same dates, with a by-day or by-month chart. Month view tiles: Quick actions, Sales this month, Projected payroll (schedule cost for the month vs paid so far), Projected profit (sales + tax − bills − payroll, on pace, vs same month last year), Bills this month, Sales by day, Bills to pay & overdue, Profit from your books, Due next 7 days, Spend by vendor, Spend vs last year, 12-month sales trend. `/app/customize` adds, removes and orders tiles per person (`overview_layouts`, `save_overview_layout`). Roll-ups via `sales_rollup` / `bill_month_totals` (SECURITY INVOKER, so RLS store limits apply). Not copied: cash tiles (owner excluded), To-do box, Trend report, Labor % box, Ask bar (AI). | #108 |
| 9 | Bank: check register with checks and withdrawals on the calendar; card sales vs card deposits | Built (batch D) | Bank tabs: Statement (import, match, categorize as before), **Check register** (`/app/bank/checks`): bank bill payments with a check number (or all bank payments), cleared when their bank line is matched, outstanding days and a 14-day flag, a month calendar of checks written and statement withdrawals. **Card deposits** (`/app/bank/card-deposits`): the owner's rule (a deposit fits 1–3 days of card sales ending 1–5 days earlier at 93%–100.5%, best near 97.5%), fee %, card days with no deposit after 5 days. bank.view + bills.view / sales.view. Not copied: turning unmatched withdrawals into paid bills, learning vendor aliases, bank spending as next year's budget. | #109 |
| 10 | Vendor statements: upload, match invoices, flag missing | Built (batch D) | Bills → More → Vendor statements (`/app/bills/statements`): import a statement CSV or paste rows (Date, Invoice #, Amount or Charges/Credits), match each line to the vendor's bills (picked by hand, then invoice number, then a single same-amount bill within 7 days), flag no-bill and different-amount lines, credits/payments, set a line aside, add every missing invoice as draft bills in one step, and list bills not on the statement. `vendor_statements`, `vendor_statement_lines`; read by bills.view members who see every store; changed with bills.create. Not copied: reading PDFs/photos (AI is off). | #110 |
| 11 | Year-end Excel report | Built (batch E) | Sales → Profit → Year-end (`/app/profit/year-end`): year totals, a warning for months with no bills or payroll, and an .xlsx (`/app/profit/year-end/xlsx`, reports.export) with Summary, Sales tax, Expenses by vendor (by month), All bills, Payroll by employee, Pay runs, Daily sales, Partner split and Bank spending. Each sheet only when the person may see it; money as dollars with totals; imported text never becomes a formula. | #111 |
| 12 | Sales categories: upload a category report, compare with prior month and year | Built (batch C) | `/app/sales/categories`: upload a month’s category or department report (CSV/Excel, Qty optional, Total rows skipped) per store; table with sales, share, qty, vs last month and vs same month last year; month tiles (`category_sales`, `save_category_month`). Report data only, not posted to the books. Subcategories are not split out. | #112 |
| 13 | Fixed-cost helpers: quick add for utilities and insurance, suggested recurring costs | Built (batch A) | `/app/bills/recurring`: quick-add chips (Rent, Credit card fee, Utilities, Phone & internet, Insurance, POS / software) and "Suggested from your bank" (withdrawals in 3+ months; needs bank.view). Both only fill in the form. Screenshot import (AI) not built. | #113 |
| 14 | Rep schedule: visit day and frequency per vendor, weekday summary, last invoice date | Partial | `/app/bills/reps` (Bills → More): weekday summary with today highlighted; per vendor the usual days, frequency, last invoice and next likely visit. Like the live app (`repSchedule()` in the owner's artifact), days and frequency are worked out from invoice dates (2+ invoices) and can't be typed in. **Why Partial (#136):** a vendor's visit day and frequency can't be set or corrected, and a vendor with fewer than 2 invoices doesn't appear at all. A per-vendor override (for example `vendors.visit_days` and `vendors.visit_frequency`) is not built; whether inferred days are enough is for the PM and the owner to decide. | #114 |
| 15 | Upkeep / maintenance schedule: suggested tasks, add task | Built (batch E) | `/app/upkeep`: overdue / coming up (30 days) / later / paused, mark done with cost and note, history, edit, pause, delete, the owner's 10 suggested tasks as one-tap chips, spend this month and year. `maintenance_tasks`, `maintenance_log`; maintenance.view to read (store-scoped when a task has a store), tasks.manage to add/change, maintenance.complete to mark done. Costs are records, not bills. Not copied: upkeep items on an Overview to-do list. | #115 |
| 16 | Small items: in-app help, storage overview, themes (4 light, 4 dark) | Built (batch E) | Menu → Help (`/app/help`): how-tos for every business feature the person can open, with Take me there. Menu → Appearance: the owner's 8 themes (Sky, Clean white, Sand, Mint; Midnight blue, Charcoal, True black, Plum), saved per device, with muted text adjusted for contrast. Menu → Storage (owners/admins): record counts by kind and invoice file size (`storage_overview`). Not copied: example data load/clear, daily JSON backups (the database is backed up by the host). | #116 |

## Already in RetailNexa (keep; not in the live app)
| Feature | Evidence |
|---|---|
| Double-entry ledger, P&L, balance sheet, cash flow, trial balance, sales tax, period close | `20261110000100_ledger.sql` and later; `/app/accounting/*` |
| Recurring bills with a daily job | `/app/bills/recurring`, `/api/cron/recurring-bills` (#64, #67) |
| Roles, per-member permissions, per-member store access | `/app/settings/team` (#76), `member_locations` + `can_access_location` |
| Audit log | `audit_logs`, `/app/audit` |
| Two-factor authentication | `/account/security`. Enforced at sign-in and in the database for users who turn it on (#96). Org, store, subscription and feature-override reads at aal1 are closed too (#118, fixed in PR #119). |
| Subscription billing, one trial per owner | `/app/billing`, `trial_claims` (#17, #73, #80) |
| HQ admin: customers, MRR, billing waivers, password resets | `/admin`, `/admin/tenants` (`sendPasswordReset` has no automated test yet) |

## Security posture
**Status: Partial.**

What's in place:
- RLS is on for every public table.
- Every SECURITY DEFINER function sets `search_path`.
- Stripe signature check plus idempotency.
- Auth rate limits.
- Admin MFA.
- The service key is server-only (#19).
- Customer 2FA is enforced (#96), including org metadata reads (#118, PR #119).

Still open:
- #30: leaked-password protection needs a paid plan.
- #13, #14: repo visibility and branch protection.
- #16: monitoring and backups.
- Private upload bucket with signed URLs and type/size checks: `invoices` (#105).
- Kiosk PIN rate limits: no kiosk yet. They come with staff and time clock (#102 or later).
- Not yet audited: that every SECURITY DEFINER function checks `auth.uid()` and the role before doing anything. All 107 set `search_path`.

## Plan facts the pricing page must match (#100)
`src/lib/billing/plans.ts` lists only shipped features. Everything else is marked "(coming soon)", and a unit test enforces this.
- **P2:** a wholesale-only subscription can't add store locations. Warehouses and offices aren't capped.

## Old-spec features not on the owner's 16-item list: waiting on the owner (#120)
These came from the older RetailOS spec (closed issues #81–#92). They aren't in the owner's live-app list, so nothing is being built for them yet. They aren't dropped either. The PM is asking the owner to **keep, defer or drop** each one. Pricing and marketing copy only lists what's built (#100); anything still advertised is marked "coming soon".

| Old spec feature | Was tracked in | State |
|---|---|---|
| Signup approval in HQ, HQ sets Retail/Wholesale (customer can't change), access-request status page | #81 | Not built. Owner decision. |
| Store switcher with an All stores view; search, filters, date range and CSV export on every list (using `csvCell`) | #82 | Not built. CSV exports also unblock the #27 L1 retest. |
| Wholesale W1–W5: Excel product import, barcode scan, tier pricing, per-customer pricing and ordering, AR and price history | #90 | Not built. Pricing shows these as "coming soon". |
| Wholesale single location: warehouse and office locations are uncapped (`store_limit_lock.sql:18`) | #99, #90 | Uncapped. Owner decision. |
| HQ: support tickets, bugs & patches, costs & P&L, export/backup | #91 | Not built |
| i18n: en/es/fr/ht/ar (RTL)/ko/zh-Hans | #92 | Not built |
| Staff beyond #102: time clock and iPad kiosk PIN (with rate limit), tasks with rotation, leave requests, private employee documents | #85 | Not built. Pricing shows "time clock and tasks (coming soon)". |
| Bills: card/ACH/check payment methods, invoice line items (item, UPC, qty, unit cost), duplicate warning | #84 | Partly in #105 and #109. Line items not built. |
| Overview alerts (uncleared checks >14 days, low-margin days, missing daily sales), sales heat map, best/worst days, items below a margin %, net profit per month and store | #87 | Partly in #108 and #103 |
| Store settings (hours, tax rate, budget), 10-second Undo, storage folders with expiry reminders, appearance accent/logo/language | #88 | Partly in #101 (budget) and #116 (themes, storage) |
| Inventory, labels and stock counts | — | Not built. Pricing shows "coming soon". |

Excluded by the owner: cash drawer (#83) and the Ask-a-question AI box.
