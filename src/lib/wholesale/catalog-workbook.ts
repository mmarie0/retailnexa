/**
 * Wholesale catalog workbook: export the editable items (and customers) sheet,
 * parse a re-upload, and preview the diff before apply_catalog_workbook writes.
 * Matching is by id inside the signed-in business, or by SKU when id is blank.
 * Missing rows are never deleted. Stock on hand is exported for reference and
 * is not changed on existing products.
 */
import { centsToInput, parseDollarsToCents } from '@/lib/money';
import { neutralizeExcelText, restoreExcelText } from './excel-safe';
import { upcKey } from './item-import';

export const MAX_CATALOG_ROWS = 5000;
export const MAX_CATALOG_FILE_BYTES = 4 * 1024 * 1024;

export const ITEM_HEADERS = [
  'id', 'sku', 'upc', 'name', 'brand', 'category', 'subcategory', 'vendor', 'bin', 'unit',
  'cost', 'price', 'case_pack', 'qty', 'is_active', 'reorder_at', 'reorder_qty',
] as const;

export const CUSTOMER_HEADERS = [
  'id', 'name', 'contact', 'email', 'phone', 'address', 'ship_address', 'terms', 'tier',
  'credit_limit', 'tax_exempt', 'resale_cert', 'cert_expiry', 'auto_email', 'on_hold', 'notes', 'is_active',
] as const;

export type ItemHeader = (typeof ITEM_HEADERS)[number];
export type CustomerHeader = (typeof CUSTOMER_HEADERS)[number];

export interface CatalogItem {
  id: string; sku: string | null; upc: string | null; name: string; brand: string | null; category: string | null;
  subcategory: string | null; vendor: string | null; bin: string | null; unit: string | null;
  cost_cents: number | null; price_cents: number; case_pack: number | null; qty: number; is_active: boolean;
  reorder_at: number | null; reorder_qty: number | null;
}

export interface CatalogCustomer {
  id: string; name: string; contact: string | null; email: string | null; phone: string | null;
  address: string | null; ship_address: string | null; terms: number; tier_id: string | null;
  credit_limit_cents: number | null; tax_exempt: boolean; resale_cert: string | null; cert_expiry: string | null;
  auto_email: boolean; on_hold: boolean; notes: string | null; is_active: boolean;
}

export interface CatalogTier { id: string; name: string; pct: number; sort: number }

export interface SheetTable { name: string; rows: string[][] }

export interface RowProblem { sheet: string; line: number; message: string; vars?: Record<string, string | number> }

export interface ParsedItemRow {
  line: number; id?: string; sku?: string | null; upc?: string | null; name?: string;
  brand?: string | null; category?: string | null; subcategory?: string | null; vendor?: string | null;
  bin?: string | null; unit?: string | null; cost_cents?: number; price_cents?: number;
  case_pack?: number | null; qty?: number; is_active?: boolean; reorder_at?: number | null; reorder_qty?: number | null;
}

export interface ParsedCustomerRow {
  line: number; id?: string; name?: string; contact?: string | null; email?: string | null; phone?: string | null;
  address?: string | null; ship_address?: string | null; terms?: number; tier?: string | null; tier_id?: string | null;
  credit_limit_cents?: number | null; tax_exempt?: boolean; resale_cert?: string | null; cert_expiry?: string | null;
  auto_email?: boolean; on_hold?: boolean; notes?: string | null; is_active?: boolean;
}

export interface ParsedCatalog {
  items: ParsedItemRow[];
  customers: ParsedCustomerRow[];
  problems: RowProblem[];
  hasItems: boolean;
  hasCustomers: boolean;
}

export class CatalogFileError extends Error {
  constructor(m: string, readonly vars?: Record<string, string | number>) { super(m); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function simplifyHeader(h: string): string {
  return h.toLowerCase().replace(/#/g, 'number').replace(/[^a-z0-9]/g, '');
}

const ITEM_ALIASES: Record<ItemHeader, string[]> = {
  id: ['id', 'itemid', 'productid'],
  sku: ['sku', 'itemnumber', 'itemno', 'itemnum', 'itemcode'],
  upc: ['upc', 'barcode', 'ean', 'gtin'],
  name: ['name', 'itemname', 'productname', 'product'],
  brand: ['brand', 'brandname'],
  category: ['category'],
  subcategory: ['subcategory'],
  vendor: ['vendor', 'supplier'],
  bin: ['bin', 'shelf', 'binshelf'],
  unit: ['unit'],
  cost: ['cost', 'unitcost', 'costdollars'],
  price: ['price', 'wholesaleprice', 'unitprice'],
  case_pack: ['casepack', 'case', 'unitspercase'],
  qty: ['qty', 'quantity', 'onhand', 'stock'],
  is_active: ['isactive', 'active'],
  reorder_at: ['reorderat', 'reorderpoint'],
  reorder_qty: ['reorderqty', 'reorderquantity'],
};

const CUSTOMER_ALIASES: Record<CustomerHeader, string[]> = {
  id: ['id', 'customerid'],
  name: ['name', 'businessname', 'customer', 'customername'],
  contact: ['contact'],
  email: ['email'],
  phone: ['phone'],
  address: ['address', 'billingaddress'],
  ship_address: ['shipaddress', 'shipto', 'shippingaddress'],
  terms: ['terms', 'paymentterms'],
  tier: ['tier', 'pricetier'],
  credit_limit: ['creditlimit', 'limit'],
  tax_exempt: ['taxexempt', 'exempt'],
  resale_cert: ['resalecert', 'certificate', 'resalenumber'],
  cert_expiry: ['certexpiry', 'certificateexpiry'],
  auto_email: ['autoemail'],
  on_hold: ['onhold', 'hold'],
  notes: ['notes', 'note'],
  is_active: ['isactive', 'active'],
};

function lookupMap<T extends string>(aliases: Record<T, string[]>): Map<string, T> {
  return new Map(Object.entries(aliases).flatMap(([f, as]) => (as as string[]).map((a) => [a, f as T])));
}
const ITEM_LOOKUP = lookupMap(ITEM_ALIASES);
const CUSTOMER_LOOKUP = lookupMap(CUSTOMER_ALIASES);

function cell(v: string | undefined): string {
  return restoreExcelText(String(v ?? '').trim());
}

function parseBool(v: string): boolean | null {
  const s = v.toLowerCase();
  if (['yes', 'y', 'true', '1', 'active'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(s)) return false;
  return null;
}

function parseQty(v: string): number | null {
  if (!/^-?\d+(\.\d{1,3})?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dollars(v: string): number | null {
  return parseDollarsToCents(v);
}

function findSheet(sheets: SheetTable[], names: string[]): SheetTable | undefined {
  const want = new Set(names.map((n) => n.toLowerCase()));
  return sheets.find((s) => want.has(s.name.trim().toLowerCase()));
}

function headerIndex<T extends string>(row: string[], lookup: Map<string, T>): { map: (T | null)[]; found: Set<T> } {
  const seen = new Set<T>();
  const map = row.map((h) => {
    const f = lookup.get(simplifyHeader(h)) ?? null;
    if (!f || seen.has(f)) return null;
    seen.add(f);
    return f;
  });
  return { map, found: seen };
}

function findHeaderRow<T extends string>(sheet: string[][], lookup: Map<string, T>, needed: T[]): { head: number; map: (T | null)[] } | null {
  for (let i = 0; i < Math.min(sheet.length, 10); i++) {
    const { map, found } = headerIndex(sheet[i], lookup);
    if (needed.every((n) => found.has(n)) || (found.size >= 3 && needed.some((n) => found.has(n)))) return { head: i, map };
  }
  return null;
}

export function isCatalogWorkbook(sheets: SheetTable[]): boolean {
  const items = findSheet(sheets, ['Items', 'Products', 'Catalog']);
  if (!items) return sheets.some((s) => {
    const h = findHeaderRow(s.rows, ITEM_LOOKUP, ['id', 'name']);
    return !!h && headerIndex(s.rows[h.head], ITEM_LOOKUP).found.has('id');
  });
  const h = findHeaderRow(items.rows, ITEM_LOOKUP, ['name']);
  return !!h && (headerIndex(items.rows[h.head], ITEM_LOOKUP).found.has('id') || items.name.toLowerCase() === 'items');
}

function moneyCell(cents: number | null | undefined): string | number | null {
  if (cents == null) return null;
  return Number(centsToInput(cents));
}

function textCell(v: string | null | undefined): string {
  return v == null || v === '' ? '' : neutralizeExcelText(v);
}

export function itemExportRows(items: CatalogItem[], seeCost: boolean): { headers: string[]; rows: (string | number | null)[][] } {
  const headers = ITEM_HEADERS.filter((h) => seeCost || h !== 'cost');
  const rows = [...items].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((it) => headers.map((h) => {
    switch (h) {
      case 'id': return it.id;
      case 'sku': return textCell(it.sku);
      case 'upc': return textCell(it.upc);
      case 'name': return textCell(it.name);
      case 'brand': return textCell(it.brand);
      case 'category': return textCell(it.category);
      case 'subcategory': return textCell(it.subcategory);
      case 'vendor': return textCell(it.vendor);
      case 'bin': return textCell(it.bin);
      case 'unit': return textCell(it.unit);
      case 'cost': return moneyCell(it.cost_cents);
      case 'price': return moneyCell(it.price_cents);
      case 'case_pack': return it.case_pack;
      case 'qty': return it.qty;
      case 'is_active': return it.is_active ? 'yes' : 'no';
      case 'reorder_at': return it.reorder_at;
      case 'reorder_qty': return it.reorder_qty;
    }
  }));
  return { headers: [...headers], rows };
}

export function customerExportRows(customers: CatalogCustomer[], tiers: CatalogTier[]): { headers: string[]; rows: (string | number | null)[][] } {
  const tierName = new Map(tiers.map((t) => [t.id, t.name]));
  const rows = [...customers].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((c) => CUSTOMER_HEADERS.map((h) => {
    switch (h) {
      case 'id': return c.id;
      case 'name': return textCell(c.name);
      case 'contact': return textCell(c.contact);
      case 'email': return textCell(c.email);
      case 'phone': return textCell(c.phone);
      case 'address': return textCell(c.address);
      case 'ship_address': return textCell(c.ship_address);
      case 'terms': return c.terms;
      case 'tier': return textCell(c.tier_id ? tierName.get(c.tier_id) ?? '' : '');
      case 'credit_limit': return moneyCell(c.credit_limit_cents);
      case 'tax_exempt': return c.tax_exempt ? 'yes' : 'no';
      case 'resale_cert': return textCell(c.resale_cert);
      case 'cert_expiry': return c.cert_expiry ?? '';
      case 'auto_email': return c.auto_email ? 'yes' : 'no';
      case 'on_hold': return c.on_hold ? 'yes' : 'no';
      case 'notes': return textCell(c.notes);
      case 'is_active': return c.is_active ? 'yes' : 'no';
    }
  }));
  return { headers: [...CUSTOMER_HEADERS], rows };
}

export const INSTRUCTION_LINES = [
  'RetailNexa wholesale catalog workbook',
  'Edit Items (and Customers, if present) in Excel or Google Sheets, then re-upload this file.',
  'Keep the id column. Do not change an id, and do not paste an id from another business.',
  'Leave id blank on a new Items row. It is matched by SKU when the SKU is already in this business; otherwise a new product is created.',
  'Leave id blank on a new Customers row to add a customer.',
  'Cost, price and credit limit are dollars (12.50), not cents.',
  'Stock on hand (qty) is shown for reference. Changing qty here does not change stock; use Adjust stock in the app.',
  'Rows missing from this file are left unchanged. This upload never deletes products or customers.',
  'organization_id and created_at are not in this file and cannot be changed.',
  'Set is_active to no to hide a product or customer. That is not a delete.',
  'Price tiers are listed for reference and are not changed by re-upload.',
];

function parseItems(sheet: SheetTable, problems: RowProblem[]): ParsedItemRow[] {
  const found = findHeaderRow(sheet.rows, ITEM_LOOKUP, ['name']);
  if (!found) throw new CatalogFileError('The Items sheet needs a heading row with at least name.');
  const { head, map } = found;
  const rows: ParsedItemRow[] = [];
  for (let i = head + 1; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i];
    const line = i + 1;
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    const row: ParsedItemRow = { line };
    const bad: { message: string; vars?: Record<string, string | number> } = { message: '' };
    map.forEach((f, ci) => {
      if (!f || bad.message) return;
      const raw = cell(cells[ci]);
      if (f === 'id') {
        if (!raw) return;
        if (!UUID.test(raw)) { bad.message = 'Id “{v0}” isn’t a valid product id'; bad.vars = { v0: raw.slice(0, 40) }; }
        else row.id = raw.toLowerCase();
        return;
      }
      if (!raw) {
        if (f === 'sku' || f === 'upc' || f === 'brand' || f === 'category' || f === 'subcategory' || f === 'vendor' || f === 'bin' || f === 'unit') row[f] = null;
        if (f === 'case_pack' || f === 'reorder_at' || f === 'reorder_qty') row[f] = null;
        return;
      }
      if (f === 'cost' || f === 'price') {
        const c = dollars(raw);
        if (c === null) { bad.message = f === 'cost' ? 'Cost “{v0}” isn’t an amount' : 'Price “{v0}” isn’t an amount'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row[f === 'cost' ? 'cost_cents' : 'price_cents'] = c;
      } else if (f === 'upc') {
        if (/e\+?\d/i.test(raw)) bad.message = 'Excel turned the UPC into a number like 7.7E+11. Format the UPC column as Text and type it again';
        else if (/[^\d\s-]/.test(raw.replace(/\.0+$/, ''))) { bad.message = 'UPC “{v0}” should be digits only'; bad.vars = { v0: raw.slice(0, 20) }; }
        else {
          const d = raw.replace(/\.0+$/, '').replace(/\D/g, '');
          if (d && (d.length < 6 || d.length > 14)) { bad.message = 'UPC “{v0}” should be 6 to 14 digits'; bad.vars = { v0: raw.slice(0, 20) }; }
          else row.upc = d || null;
        }
      } else if (f === 'is_active') {
        const b = parseBool(raw);
        if (b === null) { bad.message = 'Active “{v0}” should be yes or no'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row.is_active = b;
      } else if (f === 'case_pack') {
        if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > 100000) { bad.message = 'Case pack “{v0}” should be a whole number from 1 to 100,000'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row.case_pack = Number(raw);
      } else if (f === 'qty' || f === 'reorder_at' || f === 'reorder_qty') {
        const n = parseQty(raw);
        if (n === null || n < 0) { bad.message = f === 'qty' ? 'Qty “{v0}” isn’t a quantity' : 'Reorder “{v0}” isn’t a quantity'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row[f] = n;
      } else if (f === 'name') row.name = raw.slice(0, 160);
      else if (f === 'sku') row.sku = raw.slice(0, 60);
      else if (f === 'vendor') row.vendor = raw.slice(0, 120);
      else if (f === 'bin') row.bin = raw.slice(0, 30);
      else if (f === 'unit') row.unit = raw.slice(0, 20);
      else row[f] = raw.slice(0, 60);
    });
    if (bad.message) { problems.push({ sheet: sheet.name, line, message: bad.message, vars: bad.vars }); continue; }
    if (!row.id && !row.sku && !row.upc && !row.name) { problems.push({ sheet: sheet.name, line, message: 'Needs an id, SKU, UPC or name' }); continue; }
    rows.push(row);
  }
  if (rows.length > MAX_CATALOG_ROWS) throw new CatalogFileError('This file has {v0} products. Import up to {v1} at a time.', { v0: rows.length.toLocaleString('en-US'), v1: MAX_CATALOG_ROWS.toLocaleString('en-US') });
  return rows;
}

function parseCustomers(sheet: SheetTable, problems: RowProblem[], tiers: CatalogTier[]): ParsedCustomerRow[] {
  const found = findHeaderRow(sheet.rows, CUSTOMER_LOOKUP, ['name']);
  if (!found) throw new CatalogFileError('The Customers sheet needs a heading row with at least name.');
  const { head, map } = found;
  const byTier = new Map(tiers.map((t) => [t.name.toLowerCase(), t.id]));
  const rows: ParsedCustomerRow[] = [];
  for (let i = head + 1; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i];
    const line = i + 1;
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    const row: ParsedCustomerRow = { line };
    const bad: { message: string; vars?: Record<string, string | number> } = { message: '' };
    map.forEach((f, ci) => {
      if (!f || bad.message) return;
      const raw = cell(cells[ci]);
      if (f === 'id') {
        if (!raw) return;
        if (!UUID.test(raw)) { bad.message = 'Id “{v0}” isn’t a valid customer id'; bad.vars = { v0: raw.slice(0, 40) }; }
        else row.id = raw.toLowerCase();
        return;
      }
      if (!raw) {
        if (f === 'credit_limit') row.credit_limit_cents = null;
        else if (f === 'tier') { row.tier = null; row.tier_id = null; }
        else if (f === 'contact' || f === 'email' || f === 'phone' || f === 'address' || f === 'ship_address' || f === 'resale_cert' || f === 'cert_expiry' || f === 'notes') row[f] = null;
        return;
      }
      if (f === 'credit_limit') {
        const c = dollars(raw);
        if (c === null) { bad.message = 'Credit limit “{v0}” isn’t an amount'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row.credit_limit_cents = c;
      } else if (f === 'terms') {
        if (!/^\d+$/.test(raw) || Number(raw) > 365) { bad.message = 'Terms “{v0}” should be 0 to 365 days'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row.terms = Number(raw);
      } else if (f === 'tax_exempt' || f === 'auto_email' || f === 'on_hold' || f === 'is_active') {
        const b = parseBool(raw);
        if (b === null) { bad.message = '{v0} should be yes or no'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row[f] = b;
      } else if (f === 'email') {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(raw) || raw.length > 200) { bad.message = 'Email “{v0}” doesn’t look right'; bad.vars = { v0: raw.slice(0, 40) }; }
        else row.email = raw.toLowerCase();
      } else if (f === 'cert_expiry') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) { bad.message = 'Certificate expiry “{v0}” should be YYYY-MM-DD'; bad.vars = { v0: raw.slice(0, 20) }; }
        else row.cert_expiry = raw;
      } else if (f === 'tier') {
        const id = byTier.get(raw.toLowerCase());
        if (!id) { bad.message = 'Price tier “{v0}” isn’t one of yours'; bad.vars = { v0: raw.slice(0, 40) }; }
        else { row.tier = raw; row.tier_id = id; }
      } else if (f === 'name') row.name = raw.slice(0, 120);
      else if (f === 'contact') row.contact = raw.slice(0, 80);
      else if (f === 'phone') row.phone = raw.slice(0, 40);
      else if (f === 'address' || f === 'ship_address') row[f] = raw.slice(0, 300);
      else if (f === 'resale_cert') row.resale_cert = raw.slice(0, 60);
      else if (f === 'notes') row.notes = raw.slice(0, 1000);
    });
    if (bad.message) { problems.push({ sheet: sheet.name, line, message: bad.message, vars: bad.vars }); continue; }
    if (!row.id && !row.name) { problems.push({ sheet: sheet.name, line, message: 'Needs an id or a business name' }); continue; }
    rows.push(row);
  }
  if (rows.length > MAX_CATALOG_ROWS) throw new CatalogFileError('This file has {v0} customers. Import up to {v1} at a time.', { v0: rows.length.toLocaleString('en-US'), v1: MAX_CATALOG_ROWS.toLocaleString('en-US') });
  return rows;
}

export function parseCatalogWorkbook(sheets: SheetTable[], tiers: CatalogTier[] = []): ParsedCatalog {
  const problems: RowProblem[] = [];
  const itemsSheet = findSheet(sheets, ['Items', 'Products', 'Catalog'])
    ?? sheets.find((s) => !!findHeaderRow(s.rows, ITEM_LOOKUP, ['name']));
  const customersSheet = findSheet(sheets, ['Customers']);
  if (!itemsSheet && !customersSheet) throw new CatalogFileError('Couldn’t find an Items sheet. Download the catalog workbook and edit that file.');
  const items = itemsSheet ? parseItems(itemsSheet, problems) : [];
  const customers = customersSheet ? parseCustomers(customersSheet, problems, tiers) : [];

  const seenIds = new Map<string, number>();
  const seenSku = new Map<string, number>();
  const keptItems = items.filter((r) => {
    if (r.id) {
      const at = seenIds.get(r.id);
      if (at !== undefined) { problems.push({ sheet: itemsSheet!.name, line: r.line, message: 'Same id as row {v0}', vars: { v0: at } }); return false; }
      seenIds.set(r.id, r.line);
    }
    if (r.sku) {
      const k = r.sku.toLowerCase();
      const at = seenSku.get(k);
      if (at !== undefined) { problems.push({ sheet: itemsSheet!.name, line: r.line, message: 'Same SKU as row {v0}', vars: { v0: at } }); return false; }
      seenSku.set(k, r.line);
    }
    return true;
  });
  const seenCust = new Map<string, number>();
  const keptCust = customers.filter((r) => {
    if (!r.id) return true;
    const at = seenCust.get(r.id);
    if (at !== undefined) { problems.push({ sheet: customersSheet!.name, line: r.line, message: 'Same id as row {v0}', vars: { v0: at } }); return false; }
    seenCust.set(r.id, r.line);
    return true;
  });
  problems.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.line - b.line);
  return { items: keptItems, customers: keptCust, problems, hasItems: !!itemsSheet, hasCustomers: !!customersSheet };
}

export type DiffKind = 'update' | 'create' | 'unchanged';

export interface ItemDiff {
  kind: DiffKind; line: number; id?: string; name: string; match: 'id' | 'sku' | 'upc' | 'new';
  qtyIgnored?: boolean;
}

export interface CustomerDiff { kind: DiffKind; line: number; id?: string; name: string; match: 'id' | 'name' | 'new' }

export interface CatalogPreview {
  items: { update: number; create: number; unchanged: number; missing: number; rows: ItemDiff[] };
  customers: { update: number; create: number; unchanged: number; missing: number; rows: CustomerDiff[] };
  problems: RowProblem[];
}

function sameText(a: string | null | undefined, b: string | null | undefined) {
  return (a ?? '') === (b ?? '');
}
function sameNum(a: number | null | undefined, b: number | null | undefined) {
  return (a ?? null) === (b ?? null) || (a != null && b != null && Number(a) === Number(b));
}

function itemChanged(row: ParsedItemRow, cur: CatalogItem): boolean {
  if (row.name !== undefined && row.name !== cur.name) return true;
  if (row.sku !== undefined && !sameText(row.sku, cur.sku)) return true;
  if (row.upc !== undefined && upcKey(row.upc) !== upcKey(cur.upc) && !sameText(row.upc, cur.upc)) return true;
  if (row.brand !== undefined && !sameText(row.brand, cur.brand)) return true;
  if (row.category !== undefined && !sameText(row.category, cur.category)) return true;
  if (row.subcategory !== undefined && !sameText(row.subcategory, cur.subcategory)) return true;
  if (row.vendor !== undefined && !sameText(row.vendor, cur.vendor)) return true;
  if (row.bin !== undefined && !sameText(row.bin, cur.bin)) return true;
  if (row.unit !== undefined && !sameText(row.unit, cur.unit)) return true;
  if (row.cost_cents !== undefined && row.cost_cents !== (cur.cost_cents ?? 0)) return true;
  if (row.price_cents !== undefined && row.price_cents !== cur.price_cents) return true;
  if (row.case_pack !== undefined && !sameNum(row.case_pack, cur.case_pack)) return true;
  if (row.is_active !== undefined && row.is_active !== cur.is_active) return true;
  if (row.reorder_at !== undefined && !sameNum(row.reorder_at, cur.reorder_at)) return true;
  if (row.reorder_qty !== undefined && !sameNum(row.reorder_qty, cur.reorder_qty)) return true;
  return false;
}

function customerChanged(row: ParsedCustomerRow, cur: CatalogCustomer): boolean {
  if (row.name !== undefined && row.name !== cur.name) return true;
  if (row.contact !== undefined && !sameText(row.contact, cur.contact)) return true;
  if (row.email !== undefined && !sameText(row.email, cur.email)) return true;
  if (row.phone !== undefined && !sameText(row.phone, cur.phone)) return true;
  if (row.address !== undefined && !sameText(row.address, cur.address)) return true;
  if (row.ship_address !== undefined && !sameText(row.ship_address, cur.ship_address)) return true;
  if (row.terms !== undefined && row.terms !== cur.terms) return true;
  if (row.tier_id !== undefined && !sameText(row.tier_id, cur.tier_id)) return true;
  if (row.credit_limit_cents !== undefined && !sameNum(row.credit_limit_cents, cur.credit_limit_cents)) return true;
  if (row.tax_exempt !== undefined && row.tax_exempt !== cur.tax_exempt) return true;
  if (row.resale_cert !== undefined && !sameText(row.resale_cert, cur.resale_cert)) return true;
  if (row.cert_expiry !== undefined && !sameText(row.cert_expiry, cur.cert_expiry)) return true;
  if (row.auto_email !== undefined && row.auto_email !== cur.auto_email) return true;
  if (row.on_hold !== undefined && row.on_hold !== cur.on_hold) return true;
  if (row.notes !== undefined && !sameText(row.notes, cur.notes)) return true;
  if (row.is_active !== undefined && row.is_active !== cur.is_active) return true;
  return false;
}

export function previewCatalog(
  parsed: ParsedCatalog,
  currentItems: CatalogItem[],
  currentCustomers: CatalogCustomer[],
): CatalogPreview {
  const problems = [...parsed.problems];
  const byId = new Map(currentItems.map((i) => [i.id, i]));
  const bySku = new Map<string, CatalogItem[]>();
  const byUpc = new Map<string, CatalogItem[]>();
  for (const it of currentItems) {
    if (it.sku) {
      const k = it.sku.toLowerCase();
      bySku.set(k, [...(bySku.get(k) ?? []), it]);
    }
    const uk = upcKey(it.upc);
    if (uk) byUpc.set(uk, [...(byUpc.get(uk) ?? []), it]);
  }
  const itemRows: ItemDiff[] = [];
  const seenItem = new Set<string>();
  for (const row of parsed.items) {
    let cur: CatalogItem | undefined;
    let match: ItemDiff['match'] = 'new';
    if (row.id) {
      cur = byId.get(row.id);
      if (!cur) {
        problems.push({ sheet: 'Items', line: row.line, message: 'That id is not a product in this business' });
        continue;
      }
      match = 'id';
    } else if (row.sku) {
      const hits = bySku.get(row.sku.toLowerCase()) ?? [];
      if (hits.length > 1) { problems.push({ sheet: 'Items', line: row.line, message: 'More than one of your products has this SKU; fix those first' }); continue; }
      cur = hits[0];
      if (cur) match = 'sku';
    } else if (row.upc) {
      const hits = byUpc.get(upcKey(row.upc) ?? '') ?? [];
      if (hits.length > 1) { problems.push({ sheet: 'Items', line: row.line, message: 'More than one of your products has this UPC; fix those first' }); continue; }
      cur = hits[0];
      if (cur) match = 'upc';
    }
    if (cur) {
      if (seenItem.has(cur.id)) { problems.push({ sheet: 'Items', line: row.line, message: 'This product is already in the file' }); continue; }
      seenItem.add(cur.id);
      const qtyIgnored = row.qty !== undefined && Number(row.qty) !== Number(cur.qty);
      itemRows.push({ kind: itemChanged(row, cur) ? 'update' : 'unchanged', line: row.line, id: cur.id, name: row.name ?? cur.name, match, qtyIgnored });
    } else {
      if (!row.name) { problems.push({ sheet: 'Items', line: row.line, message: 'New products need a name' }); continue; }
      itemRows.push({ kind: 'create', line: row.line, name: row.name, match: 'new' });
    }
  }

  const custById = new Map(currentCustomers.map((c) => [c.id, c]));
  const custByName = new Map<string, CatalogCustomer[]>();
  for (const c of currentCustomers) {
    const k = c.name.toLowerCase();
    custByName.set(k, [...(custByName.get(k) ?? []), c]);
  }
  const custRows: CustomerDiff[] = [];
  const seenCust = new Set<string>();
  for (const row of parsed.customers) {
    let cur: CatalogCustomer | undefined;
    let match: CustomerDiff['match'] = 'new';
    if (row.id) {
      cur = custById.get(row.id);
      if (!cur) {
        problems.push({ sheet: 'Customers', line: row.line, message: 'That id is not a customer in this business' });
        continue;
      }
      match = 'id';
    } else if (row.name) {
      const hits = custByName.get(row.name.toLowerCase()) ?? [];
      if (hits.length === 1) { cur = hits[0]; match = 'name'; }
    }
    if (cur) {
      if (seenCust.has(cur.id)) { problems.push({ sheet: 'Customers', line: row.line, message: 'This customer is already in the file' }); continue; }
      seenCust.add(cur.id);
      custRows.push({ kind: customerChanged(row, cur) ? 'update' : 'unchanged', line: row.line, id: cur.id, name: row.name ?? cur.name, match });
    } else {
      if (!row.name) { problems.push({ sheet: 'Customers', line: row.line, message: 'New customers need a business name' }); continue; }
      custRows.push({ kind: 'create', line: row.line, name: row.name, match: 'new' });
    }
  }

  const count = <T extends { kind: DiffKind }>(rows: T[], kind: DiffKind) => rows.filter((r) => r.kind === kind).length;
  problems.sort((a, b) => a.sheet.localeCompare(b.sheet) || a.line - b.line);
  return {
    items: {
      update: count(itemRows, 'update'), create: count(itemRows, 'create'), unchanged: count(itemRows, 'unchanged'),
      missing: currentItems.filter((i) => !seenItem.has(i.id)).length, rows: itemRows,
    },
    customers: {
      update: count(custRows, 'update'), create: count(custRows, 'create'), unchanged: count(custRows, 'unchanged'),
      missing: currentCustomers.filter((c) => !seenCust.has(c.id)).length, rows: custRows,
    },
    problems,
  };
}

export function toItemRpcRow(r: ParsedItemRow): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = { line: r.line };
  for (const [k, v] of Object.entries(r)) if (k !== 'line' && v !== undefined) out[k] = v as string | number | boolean | null;
  return out;
}

export function toCustomerRpcRow(r: ParsedCustomerRow): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = { line: r.line };
  for (const [k, v] of Object.entries(r)) if (k !== 'line' && k !== 'tier' && v !== undefined) out[k] = v as string | number | boolean | null;
  return out;
}

/** Write a catalog workbook. Text cells are formula-safe; money is dollars. */
export async function writeCatalogWorkbook(opts: {
  orgName: string;
  items: CatalogItem[];
  customers?: CatalogCustomer[];
  tiers?: CatalogTier[];
  seeCost: boolean;
}): Promise<ArrayBuffer> {
  const { Workbook } = await import('exceljs');
  const wb = new Workbook();
  wb.creator = 'RetailNexa';
  const info = wb.addWorksheet('Instructions');
  info.getColumn(1).width = 110;
  INSTRUCTION_LINES.forEach((line, i) => {
    const row = info.addRow([neutralizeExcelText(line)]);
    if (i === 0) row.font = { bold: true, size: 14 };
  });
  info.addRow([]);
  info.addRow([`Business: ${neutralizeExcelText(opts.orgName)}`]);
  info.addRow(['Do not rename the Items or Customers sheets.']);

  const addSheet = (name: string, headers: string[], rows: (string | number | null)[][], money: string[], textCols: string[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = headers.map((h) => ({
      header: h, key: h,
      width: h === 'name' || h === 'notes' || h === 'address' || h === 'ship_address' ? 36 : h === 'id' ? 38 : h === 'upc' ? 16 : 14,
      style: textCols.includes(h) ? { numFmt: '@' } : money.includes(h) ? { numFmt: '0.00' } : {},
    }));
    ws.getRow(1).font = { bold: true };
    for (const r of rows) {
      const added = ws.addRow(r.map((c) => c ?? ''));
      headers.forEach((h, i) => {
        if (!textCols.includes(h)) return;
        const cell = added.getCell(i + 1);
        cell.numFmt = '@';
        if (typeof cell.value === 'string') cell.value = cell.value;
      });
    }
  };

  const items = itemExportRows(opts.items, opts.seeCost);
  addSheet('Items', items.headers, items.rows, ['cost', 'price'], ['id', 'sku', 'upc', 'name', 'brand', 'category', 'subcategory', 'vendor', 'bin', 'unit']);
  if (opts.customers) {
    const cust = customerExportRows(opts.customers, opts.tiers ?? []);
    addSheet('Customers', cust.headers, cust.rows, ['credit_limit'], ['id', 'name', 'contact', 'email', 'phone', 'address', 'ship_address', 'tier', 'resale_cert', 'notes']);
  }
  if (opts.tiers?.length) {
    const ws = wb.addWorksheet('Price tiers', { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = [
      { header: 'id', key: 'id', width: 38, style: { numFmt: '@' } },
      { header: 'name', key: 'name', width: 24, style: { numFmt: '@' } },
      { header: 'pct', key: 'pct', width: 10 },
      { header: 'sort', key: 'sort', width: 8 },
    ];
    ws.getRow(1).font = { bold: true };
    for (const t of opts.tiers) ws.addRow([t.id, neutralizeExcelText(t.name), t.pct, t.sort]);
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
