/**
 * Wholesale product import and export (Excel). Pure: the page reads the file
 * into rows of text, this finds the columns and checks each row, and the
 * database (import_items) matches products and writes them.
 */
import { parseDollarsToCents } from '@/lib/money';
import { neutralizeExcelText, restoreExcelText } from './excel-safe';

export type ImportField = 'upc' | 'name' | 'cost' | 'price' | 'sku' | 'vendor' | 'brand' | 'category' | 'subcategory';
export type ImportMode = 'add' | 'update' | 'both';
export const IMPORT_MODES: ImportMode[] = ['both', 'add', 'update'];
export const MAX_IMPORT_ROWS = 5000;

/** Column headings people use, simplified (lower case, letters and digits only, "#" read as "number"). */
const ALIASES: Record<ImportField, string[]> = {
  upc: ['upc', 'upccode', 'upcnumber', 'barcode', 'barcodenumber', 'upcbarcode', 'ean', 'gtin'],
  name: ['name', 'itemname', 'productname', 'product', 'description', 'itemdescription', 'productdescription', 'title'],
  cost: ['cost', 'unitcost', 'yourcost', 'costprice', 'itemcost', 'cost$'],
  price: ['price', 'sellprice', 'sellingprice', 'wholesaleprice', 'unitprice', 'salesprice', 'saleprice', 'listprice'],
  sku: ['sku', 'itemnumber', 'itemno', 'itemnum', 'itemcode', 'productcode', 'productnumber', 'partnumber', 'modelnumber', 'stylenumber'],
  vendor: ['vendor', 'vendorname', 'supplier', 'suppliername'],
  brand: ['brand', 'brandname', 'manufacturer'],
  category: ['category'],
  subcategory: ['subcategory'],
};

/** Export columns, in order. The import reads these same headings back. */
export const EXPORT_COLUMNS: { field: ImportField; header: string }[] = [
  { field: 'upc', header: 'UPC' },
  { field: 'name', header: 'Name' },
  { field: 'cost', header: 'Cost' },
  { field: 'price', header: 'Price' },
  { field: 'sku', header: 'Item number' },
  { field: 'vendor', header: 'Vendor' },
  { field: 'brand', header: 'Brand' },
  { field: 'category', header: 'Category' },
  { field: 'subcategory', header: 'Subcategory' },
];

export function simplifyHeader(h: string): string {
  return h.toLowerCase().replace(/#/g, 'number').replace(/no\.$/, 'no').replace(/[^a-z0-9]/g, '');
}
const LOOKUP = new Map<string, ImportField>(Object.entries(ALIASES).flatMap(([f, as]) => as.map((a) => [a, f as ImportField])));
export function fieldFor(header: string): ImportField | null {
  return LOOKUP.get(simplifyHeader(header)) ?? null;
}

/** Barcode as one key, however it was typed or scanned (same rule as private.upc_key). */
export function upcKey(v: string | null | undefined): string | null {
  const k = (v ?? '').replace(/\D/g, '').replace(/^0+/, '');
  return k || null;
}
/** Looks like a scanned barcode rather than a word search. */
export const isBarcode = (q: string) => /^\d{6,14}$/.test(q.replace(/[\s-]/g, ''));

export interface ImportRow {
  line: number; upc?: string; name?: string; cost_cents?: number; price_cents?: number;
  sku?: string; vendor?: string; brand?: string; category?: string; subcategory?: string;
}
export interface RowProblem { line: number; message: string; vars?: Record<string, string | number> }
export interface ParsedSheet { rows: ImportRow[]; problems: RowProblem[]; columns: ImportField[]; ignored: string[] }
export class ImportFileError extends Error { constructor(m: string, readonly vars?: Record<string, string | number>) { super(m); } }

/**
 * Finds the heading row (within the first 10), maps columns, and checks each
 * row. Blank cells are left out so an update keeps what's there.
 */
export function parseItemSheet(sheet: string[][]): ParsedSheet {
  let head = -1, map: (ImportField | null)[] = [];
  for (let i = 0; i < Math.min(sheet.length, 10); i++) {
    const m = sheet[i].map((c) => fieldFor(String(c ?? '')));
    const found = new Set(m.filter(Boolean));
    if (found.size >= 2 && (found.has('upc') || found.has('name') || found.has('sku'))) { head = i; map = m; break; }
  }
  if (head < 0) throw new ImportFileError('Couldn’t find the column headings. The first row should name the columns, like UPC, Name, Cost, Price, Item number, Vendor, Brand.');
  const seen = new Set<ImportField>();
  map = map.map((f) => (f && !seen.has(f) ? (seen.add(f), f) : null)); // first column wins if a heading repeats
  const ignored = sheet[head].filter((c, i) => String(c ?? '').trim() && !map[i]).map((c) => String(c).trim());

  const rows: ImportRow[] = [], problems: RowProblem[] = [];
  for (let i = head + 1; i < sheet.length; i++) {
    const cells = sheet[i];
    const line = i + 1;
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    const row: ImportRow = { line };
    let bad: Omit<RowProblem, 'line'> | null = null;
    map.forEach((f, ci) => {
      if (!f || bad) return;
      const v = restoreExcelText(String(cells[ci] ?? '').trim());
      if (!v) return;
      if (f === 'cost' || f === 'price') {
        const c = parseDollarsToCents(v);
        if (c === null) bad = { message: f === 'cost' ? 'Cost “{v0}” isn’t an amount' : 'Price “{v0}” isn’t an amount', vars: { v0: v.slice(0, 20) } };
        else row[f === 'cost' ? 'cost_cents' : 'price_cents'] = c;
      } else if (f === 'upc') {
        if (/e\+?\d/i.test(v)) bad = { message: 'Excel turned the UPC into a number like 7.7E+11. Format the UPC column as Text and type it again' };
        else if (/[^\d\s-]/.test(v.replace(/\.0+$/, ''))) bad = { message: 'UPC “{v0}” should be digits only', vars: { v0: v.slice(0, 20) } };
        else {
          const d = v.replace(/\.0+$/, '').replace(/\D/g, '');
          if (d.length < 6 || d.length > 14) bad = { message: 'UPC “{v0}” should be 6 to 14 digits', vars: { v0: v.slice(0, 20) } };
          else row.upc = d;
        }
      } else {
        row[f] = v.slice(0, f === 'name' ? 160 : f === 'vendor' ? 120 : 60);
      }
    });
    if (bad) { problems.push({ line, ...(bad as Omit<RowProblem, 'line'>) }); continue; }
    if (!row.upc && !row.sku && !row.name) { problems.push({ line, message: 'Needs a UPC, item number or name' }); continue; }
    rows.push(row);
  }
  if (rows.length > MAX_IMPORT_ROWS) throw new ImportFileError('This file has {v0} products. Import up to {v1} at a time.', { v0: rows.length.toLocaleString('en-US'), v1: MAX_IMPORT_ROWS.toLocaleString('en-US') });
  // Same barcode twice in one file: keep the first, report the rest.
  const firstAt = new Map<string, number>();
  const kept = rows.filter((r) => {
    const k = upcKey(r.upc);
    if (!k) return true;
    const at = firstAt.get(k);
    if (at !== undefined) { problems.push({ line: r.line, message: 'Same UPC as row {v0}', vars: { v0: at } }); return false; }
    firstAt.set(k, r.line);
    return true;
  });
  problems.sort((a, b) => a.line - b.line);
  return { rows: kept, problems, columns: map.filter((f): f is ImportField => !!f), ignored };
}

/** The row shape import_items expects. */
export function toRpcRow(r: ImportRow): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(r)) if (v !== undefined) out[k] = v;
  return out;
}

export interface ExportItem {
  upc: string | null; name: string; cost_cents: number | null; price_cents: number; sku: string | null;
  vendor: string | null; brand: string | null; category: string | null; subcategory: string | null;
}
/** Rows for the Excel export. Cost is left out for people who can't see it. */
export function exportRows(items: ExportItem[], seeCost: boolean): { headers: string[]; rows: (string | number | null)[][] } {
  const cols = EXPORT_COLUMNS.filter((c) => seeCost || c.field !== 'cost');
  const val = (it: ExportItem, f: ImportField): string | number | null => {
    switch (f) {
      case 'cost': return it.cost_cents == null ? null : it.cost_cents / 100;
      case 'price': return it.price_cents / 100;
      default: {
        const v = it[f] ?? null;
        return typeof v === 'string' ? neutralizeExcelText(v) : v;
      }
    }
  };
  return { headers: cols.map((c) => c.header), rows: [...items].sort((a, b) => a.name.localeCompare(b.name)).map((it) => cols.map((c) => val(it, c.field))) };
}
