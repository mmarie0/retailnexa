/**
 * The product graphics on the homepage. Each file in public/screenshots is a 4800×2700 WebP
 * (a framed view of the real app plus callouts), shown through next/image so visitors get a
 * right-sized copy. Alt text describes what is on screen; captions say what it does for you.
 */
export const SHOT_WIDTH = 4800;
export const SHOT_HEIGHT = 2700;

export type Shot = {
  /** Short tab label. */
  label: string;
  src: string;
  alt: string;
  caption: string;
};

export const RETAIL_OVERVIEW: Shot = {
  label: 'Overview',
  src: '/screenshots/retail-overview.webp',
  alt: 'RetailNexa overview for Bella Beauty Supply: today’s sales, month to date, projected profit and payroll, and bills coming due, with callouts.',
  caption: 'Know where you stand before you lock up.',
};

export const RETAIL_SHOTS: Shot[] = [
  RETAIL_OVERVIEW,
  {
    label: 'Sales',
    src: '/screenshots/retail-sales.webp',
    alt: 'Daily register sales by store, with cash, card and tax totals for each day.',
    caption: 'Every register day, totaled, without switching POS.',
  },
  {
    label: 'Bills',
    src: '/screenshots/retail-bills.webp',
    alt: 'Vendor bills for the month: amount left to pay, paid so far, the monthly budget and a calendar of due dates.',
    caption: 'Every vendor bill and what’s due this week, in one place.',
  },
];

export const WHOLESALE_SHOTS: Shot[] = [
  {
    label: 'Overview',
    src: '/screenshots/wholesale-overview.webp',
    alt: 'Wholesale overview for Bayline Beauty Distributors: amount owed, sales this month, open orders, stock on hand, payments coming in and items to reorder.',
    caption: 'What’s owed, what to pick, what to reorder, at a glance.',
  },
  {
    label: 'Orders',
    src: '/screenshots/wholesale-orders.webp',
    alt: 'Open wholesale orders listed by status: open, picking and ready to ship.',
    caption: 'Build case-pack orders and move them from pick to invoice.',
  },
  {
    label: 'Customers',
    src: '/screenshots/wholesale-customers.webp',
    alt: 'Wholesale customers with price tiers, Net 30 and Net 60 terms, credit limits and what each one owes.',
    caption: 'Price tiers, credit limits and terms for every customer.',
  },
  {
    label: 'Invoices',
    src: '/screenshots/wholesale-invoices.webp',
    alt: 'Customer invoices with open balances, overdue amounts and aging by due date.',
    caption: 'Invoices and open balances, by due date.',
  },
  {
    label: 'Payments',
    src: '/screenshots/wholesale-payments.webp',
    alt: 'Scheduled customer payments by ACH and card, checks to deposit and outstanding balances.',
    caption: 'Net 30 or 60, paid by ACH or card.',
  },
];

export const BOOKS_SHOTS: Shot[] = [
  {
    label: 'Profit & loss',
    src: '/screenshots/retail-profit-loss.webp',
    alt: 'Profit and loss for the month: net sales, cost of goods sold, gross profit, operating expenses and operating profit.',
    caption: 'Profit and loss that ties to your sales and bills.',
  },
];
