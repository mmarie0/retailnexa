import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { makeT } from './config';
import { plainT } from './testing';
import { untranslatedText } from './scan';
import NOT_YET from './not-yet-arabic.json';
import { APP_HELP } from '@/content/app-help';

const PAGES = [
  'src/app/app/audit/page.tsx', 'src/app/app/help/page.tsx', 'src/app/account/security/page.tsx', 'src/app/invite/[token]/page.tsx',
  'src/app/admin/mfa/mfa-client.tsx', 'src/components/data/trend-chart.tsx', 'src/components/ui.tsx',
];

/** #221 b14: Audit log, in-app Help, account security (two-factor), team invite and the trend chart. */
describe('Arabic: Help, audit log, two-factor and invite', () => {
  it('these screens are off the not-yet list and show no English outside t()', () => {
    expect(PAGES.filter((f) => (NOT_YET as string[]).includes(f))).toEqual([]);
    expect(PAGES.flatMap((f) => untranslatedText(f).map((x) => `${f}:${x}`))).toEqual([]);
  });
  it('every in-app help title, summary, step and tip has Arabic (they reach t() as variables)', () => {
    const texts = APP_HELP.flatMap((h) => [h.title, h.what, ...h.steps, ...(h.tip ? [h.tip] : [])]);
    expect(texts.filter((x) => !(x in AR))).toEqual([]);
  });
  it('the help page translates each entry, not just its headings', () => {
    const src = fs.readFileSync('src/app/app/help/page.tsx', 'utf8');
    for (const s of ['t(h.title)', 't(h.what)', 't(s)', 't(h.tip)']) expect(src).toContain(s);
  });
  it('audit log actor names chosen in code have Arabic', () => {
    expect(['System', 'RetailNexa support', 'Team member'].filter((k) => !(k in AR))).toEqual([]);
  });
  it('two-factor messages keep the Supabase error text in Arabic and are unchanged in English', () => {
    // plainT drops the direction isolates t() adds around filled-in values (#247); the wording is what's checked here.
    const ar = plainT(makeT(AR));
    expect(ar('Could not turn two-factor off: {v0}', { v0: 'AAL2 required' })).toBe('تعذّر إيقاف التحقق بخطوتين: AAL2 required');
    expect(makeT(null)('Could not start two-factor setup: {v0}. Reload the page to try again.', { v0: 'x' }))
      .toBe('Could not start two-factor setup: x. Reload the page to try again.');
  });
  it('account security names the signed-in email in both languages', () => {
    const k = 'Signed in as {v0}. Add an authenticator app so a password alone can’t open your account.';
    expect(makeT(AR)(k, { v0: 'a@b.co' })).toContain('a@b.co');
    expect(makeT(null)(k, { v0: 'a@b.co' })).toMatch(/^Signed in as a@b\.co\./);
  });
  it('2FA setup runs only on mount, a mode change or "Set up again", never because the dictionary arrived again (#250)', () => {
    const src = fs.readFileSync('src/app/admin/mfa/mfa-client.tsx', 'utf8');
    const setup = src.slice(src.indexOf('listFactors') - 400, src.indexOf('async function submit'));
    expect(setup).toMatch(/\}, \[mode, attempt\]\);/);
    expect(setup).not.toMatch(/\[mode, attempt, t\]/);
    expect(setup).toMatch(/tRef\.current\(/);
  });
});
