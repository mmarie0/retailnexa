import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import NOT_YET from './not-yet-arabic.json';

// The Auditor's #247 Low: amounts in JSX right after Arabic words, outside t() and .num, aren't isolated.
function tsx(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? tsx(p) : p.endsWith('.tsx') && !p.endsWith('.test.tsx') ? [p] : [];
  });
}
const APP = tsx('src/app/app').filter((f) => !(NOT_YET as string[]).includes(f));
const AMOUNT = /\b(formatMoney|money0?)\(/;

describe('amounts next to Arabic words stay $12.50 (#247 audit Low sweep)', () => {
  it('an amount inside an <option> (which cannot hold a .num span) is wrapped in ltr()', () => {
    const bad = APP.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
      .filter((l) => /<option\b/.test(l) && AMOUNT.test(l) && !/ltr\((formatMoney|money0?)\(/.test(l))
      .map((l) => `${f}: ${l.trim().slice(0, 120)}`));
    expect(bad).toEqual([]);
  });
  it('no amount is glued to English words in a template string', () => {
    const bad = APP.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
      .filter((l) => /\$\{(formatMoney|money0?)\([^`]*?\)\} [a-z]/.test(l))
      .map((l) => `${f}: ${l.trim().slice(0, 120)}`));
    expect(bad).toEqual([]);
  });
  it('the inline amounts QA and the Auditor named are isolated', () => {
    const read = (f: string) => fs.readFileSync(f, 'utf8');
    expect(read('src/app/app/page.tsx')).toContain(`{ltr(formatMoney(b.paid))} {t('of')} {ltr(formatMoney(b.total))}`);
    expect(read('src/app/app/bills/due-view.tsx')).toContain(`<b>{ltr(formatMoney(after))}</b>`);
    expect(read('src/app/app/upkeep/page.tsx')).toContain('ltr(formatMoney(x.spentCents))');
    expect(read('src/app/app/wholesale/payments/page.tsx')).toMatch(/<Eyebrow>\{title\} · <span className="num">\{money\(/);
  });
  it('the wholesale payments summary line is in Arabic', () => {
    const ar = plainT(makeT(AR));
    for (const k of ['{v0} overdue', '{v0} scheduled', '{v0} not scheduled', 'next {v0}', 'last paid {v0}', 'no payments yet']) expect(AR[k], k).toBeTruthy();
    expect(ar('{v0} scheduled', { v0: '$5.00' })).toBe('$5.00 مجدول');
  });
});

describe('#246 QA leftovers', () => {
  it('theme names and storage units are in Arabic', async () => {
    const { THEMES } = await import('@/lib/themes');
    expect(THEMES.map((th) => th.name).filter((k) => !AR[k])).toEqual([]);
    expect(fs.readFileSync('src/app/app/settings/appearance/page.tsx', 'utf8')).toContain('{t(th.name)}');
    const storage = fs.readFileSync('src/app/app/settings/storage/page.tsx', 'utf8');
    expect(storage).not.toMatch(/\} (KB|MB)`/);
    const ar = plainT(makeT(AR));
    expect(ar('{v0} KB', { v0: 12 })).toBe('12 كيلوبايت');
    expect(ar('{v0} MB', { v0: '1.5' })).toBe('1.5 ميغابايت');
  });
  it('text chevrons ‹ › are not flipped: the bidi algorithm already mirrors them in Arabic', () => {
    const bad = APP.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n')
      .filter((l) => /rtl-flip[^>]*>[‹›]</.test(l)).map((l) => `${f}: ${l.trim().slice(0, 100)}`));
    expect(bad).toEqual([]);
  });
});
