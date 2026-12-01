import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { formatMoney } from '../billing/plans';
import { ltr, makeT } from './config';
import { dropFsi, plainT } from './testing';
import { allTsx, untranslatedText } from './scan';
import NOT_YET from './not-yet-arabic.json';
import { AREAS, BILLS_MORE, BOTTOM } from '../../app/app/nav';
import { PERMISSIONS, PERMISSION_HINTS, ROLE_LABELS } from '../auth/permissions';

/** Every literal t('…') phrase in the app, read from the source files. */
function phrases(): Set<string> {
  const out = new Set<string>();
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !/\.test\./.test(e.name)) {
        const s = fs.readFileSync(p, 'utf8');
        for (const m of s.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) out.add(m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
      }
    }
  };
  walk(path.join(process.cwd(), 'src'));
  return out;
}

describe('Arabic', () => {
  it('has a translation for every t() phrase in the code', () => {
    const missing = [...phrases()].filter((k) => !(k in AR));
    expect(missing).toEqual([]);
  });
  it('translates every menu name', () => {
    const labels = [...AREAS.flatMap((a) => [a.label, ...Object.values(a.labelFor ?? {}), ...a.pages.map((p) => p.label)]), ...BILLS_MORE.map((p) => p.label)];
    expect(labels.filter((l) => !(l in AR))).toEqual([]);
    expect(Object.keys(BOTTOM)).toEqual(['retail', 'wholesale', 'both']);
  });
  it('translates every permission, permission hint and role name (shown on the Team page)', () => {
    const labels = [...Object.values(PERMISSIONS).map((p) => p.label), ...Object.values(PERMISSION_HINTS), ...Object.values(ROLE_LABELS)];
    expect(labels.filter((l) => !(l! in AR))).toEqual([]);
  });
  it('the commission permission says what it does: reps always see their own, everyone’s needs the manage permission (#211)', () => {
    expect(PERMISSIONS['commissions.view'].label).toBe('Open the Commissions and Sales reps pages');
    expect(PERMISSION_HINTS['commissions.view']).toMatch(/always see their own commission/);
    expect(PERMISSION_HINTS['commissions.view']).toContain(PERMISSIONS['commissions.manage'].label);
    expect(makeT(AR)(PERMISSIONS['commissions.view'].label)).not.toBe(PERMISSIONS['commissions.view'].label);
  });
  it('keeps every {placeholder} in the translation', () => {
    // A placeholder glued to a word ("bill{v1}") is an English plural ending and may be dropped in Arabic.
    // Arabic one/two plural forms (tn()) say the count in the word itself: يوم واحد، يومان.
    const lost = Object.entries(AR).filter(([en]) => !/\|(one|two)$/.test(en)).filter(([en, ar]) => (en.match(/\{\w+\}/g) ?? []).some((v) => !en.match(new RegExp(`[A-Za-z]\\${v}`)) && !ar.includes(v)));
    expect(lost.map(([en]) => en)).toEqual([]);
  });
  it('fills placeholders and falls back to English', () => {
    const t = plainT(makeT(AR));
    expect(t('{n}% off', { n: 5 })).toBe('خصم 5%');
    expect(t('Not translated yet')).toBe('Not translated yet');
    expect(makeT(null)('{v0} free', { v0: 3 })).toBe('3 free');
  });

  it('isolates filled-in values in Arabic sentences only (#244 audit Low)', () => {
    const ar = makeT(AR), en = makeT(null);
    // An amount, range or date keeps its own direction inside right-to-left text.
    expect(ar('{n}% off', { n: 5 })).toBe('خصم ⁨5⁩%');
    expect(ar('Owed on {v0}', { v0: formatMoney(-1200) })).toContain(`⁨${formatMoney(-1200)}⁩`);
    // English, and Arabic text with no translation yet, are unchanged.
    expect(en('{n}% off', { n: 5 })).toBe('5% off');
    expect(ar('Not translated {v0}', { v0: 'yet' })).toBe('Not translated yet');
    expect(makeT({})('{n}% off', { n: 5 })).toBe('5% off');
    // An ltr() amount inside a value keeps its own isolate when the test helper drops t()'s.
    expect(dropFsi(ar('{n}% off', { n: ltr('$1') }))).toBe('خصم \u2066$1\u2069%');
  });

  it('a negative amount keeps its minus in front in right-to-left text; other amounts are unchanged (#244 audit Low)', () => {
    expect(formatMoney(-1200)).toBe('\u200e-$12.00');
    expect(formatMoney(-123456)).toBe('\u200e-$1,234.56');
    expect(formatMoney(1250)).toBe('$12.50');
    expect(formatMoney(0)).toBe('$0.00');
    // Negative zero (from -(sum) when the sum is 0) is plain $0.00, never "-$0.00" (QA S2 on #247: «$0.00-» in Arabic).
    expect(formatMoney(-0)).toBe('$0.00');
    expect(Object.is(-0, -[0].reduce((a, b) => a + b, 0))).toBe(true);
    // Positive prices are used in copy that is also a translation key, so they must stay plain.
    expect(formatMoney(9999)).toBe('$99.99');
  });

  it('inline amounts are isolated in Arabic pages without changing direction (#244 audit Low)', () => {
    const css = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8');
    expect(css).toMatch(/\[dir='rtl'\] \.num \{ unicode-bidi: isolate; \}/);
    expect(css).not.toMatch(/\.num[^{]*\{[^}]*direction:/);
  });

  it('every screen outside the not-yet list shows its text through t() (new pages included)', () => {
    const waiting = new Set<string>(NOT_YET);
    const problems = allTsx().filter((f) => !f.startsWith('src/demo/') && !waiting.has(f))
      .flatMap((f) => untranslatedText(f).map((x) => `${f}:${x}`));
    // Wrap the text in t('…') and add its Arabic to src/lib/i18n/ar.ts.
    expect(problems).toEqual([]);
  });
  it('the not-yet list only shrinks: files listed there still have English and still exist', () => {
    const done = (NOT_YET as string[]).filter((f) => !allTsx().includes(f) || untranslatedText(f).length === 0);
    // Remove these from src/lib/i18n/not-yet-arabic.json.
    expect(done).toEqual([]);
  });
});
