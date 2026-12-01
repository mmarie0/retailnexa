/**
 * Reads the wholesale product import's .xlsx (importItems) safely. The upload is
 * capped at 900 KB, but a zip can inflate far past that, and the sizes it lists
 * in its directory can be forged. So the real inflated bytes are counted first
 * (checkInflatedSize, #129) and readXlsxLite only runs on a file under the cap.
 */
import { LiteRowLimitError, readXlsxLite } from './xlsx-lite';
import { checkInflatedSize } from './zip-guard';

/** 5,000–6,000 products unpack to a few MB; 20 MB leaves room for styles and wide sheets. */
export const ITEM_IMPORT_MAX_UNZIPPED = 20 * 1024 * 1024;

export class ItemXlsxTooLarge extends Error {
  constructor() { super('workbook inflates past the import limit'); }
}

/** More rows than the import reads (#256 Low 1), so the action can say how many instead of "couldn't be read". */
export class ItemXlsxTooManyRows extends Error {
  constructor(readonly maxRows: number) { super(`more than ${maxRows} rows`); }
}

/** The first tab with any text in it, as rows of text cells. Throws ItemXlsxTooLarge, ItemXlsxTooManyRows, or another error when unreadable. */
export async function readItemXlsx(data: ArrayBuffer, maxRows = 6000, limit = ITEM_IMPORT_MAX_UNZIPPED): Promise<string[][]> {
  const check = await checkInflatedSize(data, limit);
  if (!check.ok) {
    if (check.reason === 'too-large') throw new ItemXlsxTooLarge();
    throw new Error('unreadable zip');
  }
  let tabs;
  try { tabs = await readXlsxLite(data, maxRows); } catch (e) {
    if (e instanceof LiteRowLimitError) throw new ItemXlsxTooManyRows(maxRows);
    throw e;
  }
  return tabs.find((s) => s.rows.some((r) => r.some((c) => c.trim())))?.rows ?? [];
}
