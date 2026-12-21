/**
 * Reads every tab of a wholesale catalog workbook, with the same zip-bomb and
 * row-count guards as the product import.
 */
import { LiteRowLimitError, readXlsxLite, type LiteSheet } from './xlsx-lite';
import { checkInflatedSize } from './zip-guard';
import { ITEM_IMPORT_MAX_UNZIPPED, ItemXlsxTooLarge, ItemXlsxTooManyRows } from './item-xlsx';

export const CATALOG_XLSX_MAX_ROWS = 12_000;

export async function readCatalogXlsx(data: ArrayBuffer, maxRows = CATALOG_XLSX_MAX_ROWS, limit = ITEM_IMPORT_MAX_UNZIPPED): Promise<LiteSheet[]> {
  const check = await checkInflatedSize(data, limit);
  if (!check.ok) {
    if (check.reason === 'too-large') throw new ItemXlsxTooLarge();
    throw new Error('unreadable zip');
  }
  try {
    return await readXlsxLite(data, maxRows);
  } catch (e) {
    if (e instanceof LiteRowLimitError) throw new ItemXlsxTooManyRows(maxRows);
    throw e;
  }
}
