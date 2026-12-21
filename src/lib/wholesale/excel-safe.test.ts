import { describe, expect, it } from 'vitest';
import { isFormulaText, neutralizeExcelText, restoreExcelText } from './excel-safe';

describe('excel formula neutralization', () => {
  it('prefixes formula-looking text and leaves names and numbers alone', () => {
    expect(neutralizeExcelText('=1+1')).toBe("'=1+1");
    expect(neutralizeExcelText('+cmd')).toBe("'+cmd");
    expect(neutralizeExcelText('-2+3')).toBe("'-2+3");
    expect(neutralizeExcelText('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(neutralizeExcelText(' =HYPERLINK("http://x")')).toBe("' =HYPERLINK(\"http://x\")");
    expect(neutralizeExcelText('Braid 3X')).toBe('Braid 3X');
    expect(isFormulaText('12.50')).toBe(false);
  });

  it('round-trips a neutralized cell back to the original text', () => {
    for (const s of ['=1+1', '+x', '-2+3', '@SUM(A1)', 'Plain']) {
      expect(restoreExcelText(neutralizeExcelText(s))).toBe(s);
    }
  });
});
