/**
 * Spreadsheet formula-injection guards for wholesale Excel export and re-upload.
 * Text that starts with = + - @ (after leading space) is stored with a leading
 * apostrophe so Excel and Sheets treat it as text. Numbers stay numbers.
 */
const FORMULA_START = /^[\s]*[=+\-@]|^[\t\r]/;

export function neutralizeExcelText(value: string): string {
  return FORMULA_START.test(value) ? `'${value}` : value;
}

/** Undo neutralizeExcelText so a round-trip keeps the original product name. */
export function restoreExcelText(value: string): string {
  if (value.startsWith("'") && FORMULA_START.test(value.slice(1))) return value.slice(1);
  return value;
}

export function isFormulaText(value: string): boolean {
  return FORMULA_START.test(value);
}
