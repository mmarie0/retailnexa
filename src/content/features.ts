/**
 * Single source of truth for what the marketing site says the product does.
 * `status` MUST reflect what is actually shipped and tested — update it when a
 * module is released (see docs/PROJECT_STATUS.md). Pages render an
 * "In development" badge for anything not yet available.
 */
export type FeatureStatus = 'available' | 'in_development';

export interface Feature {
  title: string;
  body: string;
  status: FeatureStatus;
}

export const RETAIL_FEATURES: Feature[] = [
  { title: 'Daily sales at a glance', body: 'Today, yesterday, the last 7 days and month to date, compared with the same weekdays last year. Import register reports from your POS as CSV or enter a day by hand.', status: 'available' },
  { title: 'Bills and vendors', body: 'Vendors with payment terms; bills entered by managers, approved by your accountant and paid in full or in parts; an aging report of what you owe.', status: 'available' },
  { title: 'Monthly sales report', body: 'Upload your POS’s month-end report to keep transactions, average sale and monthly totals. RetailNexa works with the POS you already have; it isn’t a register.', status: 'available' },
  { title: 'Staff, schedules and payroll records', body: 'Employees, weekly schedules, labor % and pay-run records with paystubs. Pay runs are records only; no tax filing.', status: 'available' },
  { title: 'Time clock and tasks', body: 'Clock in and out, timesheets, and tasks with photo proof and manager sign-off.', status: 'in_development' },
  { title: 'Multiple stores', body: 'Add each store under one account. Every sale and bill shows its store, and you can limit a team member to the stores they work at. Reports and totals are for the whole business.', status: 'available' },
];

export const WHOLESALE_FEATURES: Feature[] = [
  { title: 'Products and stock', body: 'Products with SKUs, UPCs, case packs and bins. Adjust stock with a reason, see what open orders hold, stock value at cost and what needs reordering.', status: 'available' },
  { title: 'Customer pricing and credit', body: 'Price tiers, payment terms and credit limits for each customer, with a warning when a customer is over their limit or overdue.', status: 'available' },
  { title: 'Orders, picking and invoicing', body: 'Build orders and quotes on the order screen, add a case in one tap, tick off lines as you pick, then invoice: stock comes out and the customer’s terms start.', status: 'available' },
  { title: 'Sales reps and commissions', body: 'Reps log in to place orders and see their own commission. The account owner sees every rep’s rate and commission.', status: 'available' },
  { title: 'Barcode labels', body: 'Print barcode labels for your products.', status: 'in_development' },
  { title: 'Vendor price history', body: 'Every vendor’s invoices and prices over time, with alerts when a price goes up.', status: 'in_development' },
  { title: 'Customer statements', body: 'Monthly statements of what each customer owes.', status: 'in_development' },
  { title: 'Ordering portal', body: 'A branded ordering page your customers use to search, reorder and save carts.', status: 'in_development' },
  { title: 'Warehouse operations', body: 'Purchase orders, receiving, packing, partial shipments, backorders and returns.', status: 'in_development' },
  { title: 'Multiple warehouses', body: 'Track stock in each warehouse separately under one account. Today stock is one count per product.', status: 'in_development' },
];

export const ACCOUNTING_FEATURES: Feature[] = [
  { title: 'Double-entry ledger', body: 'Chart of accounts, journal entries and a trial balance that always balances. Posted entries can’t be edited, only reversed.', status: 'available' },
  { title: 'Real financial statements', body: 'Profit and loss for any period and a balance sheet for any date (accrual basis), plus a sales tax summary.', status: 'available' },
  { title: 'Cash flow statement', body: 'Where cash came from and went for any period, tied out to your cash and bank balances.', status: 'available' },
  { title: 'Cash-basis reports', body: 'Every report on a cash basis as well as accrual.', status: 'in_development' },
  { title: 'Payables', body: 'Partial payments, an aging report by vendor, and deposits, tax payments and owner draws recorded with the right accounting.', status: 'available' },
  { title: 'Recurring bills', body: 'Rent, utilities and card-terminal fees on a weekly, monthly, quarterly or yearly schedule, created as draft bills to approve and never duplicated.', status: 'available' },
  { title: 'Receivables and credit memos', body: 'Customer invoices, credit memos, refunds and receivables aging.', status: 'in_development' },
  { title: 'Bank reconciliation', body: 'Import your bank statement and match every line to a bill payment, deposit or entry, or post it straight to an account.', status: 'available' },
  { title: 'Accountant access', body: 'Invite your accountant with their own role. Every change is recorded in the audit log.', status: 'available' },
];

export const PLATFORM_FEATURES: Feature[] = [
  { title: 'Roles and permissions', body: 'Owner, admin, manager, accountant, sales rep, employee and viewer, with per-person adjustments.', status: 'available' },
  { title: 'Audit log', body: 'A permanent record of who changed what, which no one can edit or delete.', status: 'available' },
  { title: 'Your data, exportable', body: 'Export your records at any time, including after you cancel.', status: 'available' },
  { title: 'Ask RetailNexa', body: 'Ask questions about your numbers in plain English, with links back to the records behind every answer.', status: 'in_development' },
];
