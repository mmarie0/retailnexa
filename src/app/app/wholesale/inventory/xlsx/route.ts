import ExcelJS from 'exceljs';
import { can, getOrgContext } from '@/lib/auth/context';
import { exportRows } from '@/lib/wholesale/item-import';
import { writeCatalogWorkbook } from '@/lib/wholesale/catalog-workbook';
import { canSeeCost, loadCustomers, loadItems, loadTiers } from '../../_data';
import { SHEET_DOWNLOADS_PER_10_MIN } from '@/lib/wholesale/lookup-pace';
import { rateLimit } from '@/lib/request';

/**
 * All of a Wholesale business's products as an Excel file, in the same columns
 * the import reads (so it doubles as the import template). ?template=1 gives
 * just the headings. Cost only for people who may see it.
 * ?catalog=1 is the editable catalog workbook (stable ids, extra columns,
 * customers) and is only for wholesale.catalog.manage.
 */
export async function GET(req: Request) {
  const ctx = await getOrgContext();
  if (ctx.org.businessType === 'retail') return new Response('Not found', { status: 404 });
  if (!can(ctx, 'inventory.view') && !can(ctx, 'wholesale.catalog.manage')) return new Response('Not allowed', { status: 403 });
  const url = new URL(req.url);
  const template = url.searchParams.get('template') === '1';
  const catalog = url.searchParams.get('catalog') === '1';
  if (catalog && !can(ctx, 'wholesale.catalog.manage')) return new Response('Not allowed', { status: 403 });
  if (!template && !(await rateLimit(`ws-sheet:org:${ctx.org.id}`, SHEET_DOWNLOADS_PER_10_MIN, 600))) {
    return new Response('Too many downloads. Wait a few minutes and try again.', { status: 429, headers: { 'Retry-After': '300' } });
  }
  const seeCost = canSeeCost(ctx);
  const safe = ctx.org.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business';

  if (catalog) {
    const seeCustomers = can(ctx, 'wholesale.customers.manage');
    const [items, customers, tiers] = await Promise.all([
      template ? Promise.resolve([]) : loadItems(ctx.org.id),
      seeCustomers && !template ? loadCustomers(ctx.org.id) : Promise.resolve([]),
      loadTiers(ctx.org.id),
    ]);
    const buf = await writeCatalogWorkbook({
      orgName: ctx.org.name, items, customers: seeCustomers ? customers : undefined, tiers, seeCost: true,
    });
    return new Response(new Uint8Array(buf), { headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${safe}-catalog.xlsx"`,
      'Cache-Control': 'private, no-store',
    } });
  }

  const items = template ? [] : await loadItems(ctx.org.id);
  const { headers, rows } = exportRows(items, seeCost);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'RetailNexa';
  const ws = wb.addWorksheet('Products', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = headers.map((h) => ({
    header: h, key: h,
    width: h === 'Name' ? 40 : h === 'UPC' ? 16 : h === 'Cost' || h === 'Price' ? 11 : 18,
    // UPC and item number as text so Excel keeps leading zeros and long barcodes.
    style: h === 'UPC' || h === 'Item number' ? { numFmt: '@' } : h === 'Cost' || h === 'Price' ? { numFmt: '0.00' } : {},
  }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) ws.addRow(r.map((c) => c ?? ''));

  const buf = await wb.xlsx.writeBuffer();
  return new Response(new Uint8Array(buf as ArrayBuffer), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${safe}-${template ? 'product-template' : 'products'}.xlsx"`,
    'Cache-Control': 'private, no-store',
  } });
}
