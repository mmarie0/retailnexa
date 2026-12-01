import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AR } from './ar';
import { ERROR_PAGE_AR, localeFromCookie } from './error-locale';

describe('language on the root 404 and global-error (launch checklist)', () => {
  it('reads rn_lang from document.cookie', () => {
    expect(localeFromCookie('rn_lang=ar')).toBe('ar');
    expect(localeFromCookie('rn_theme=plum; rn_lang=ar; other=1')).toBe('ar');
    expect(localeFromCookie(' rn_lang = en ')).toBe('en');
  });
  it('falls back to English for no cookie, an unknown value or a look-alike name', () => {
    expect(localeFromCookie('')).toBe('en');
    expect(localeFromCookie(undefined)).toBe('en');
    expect(localeFromCookie('rn_lang=fr')).toBe('en');
    expect(localeFromCookie('xrn_lang=ar; rn_language=ar')).toBe('en');
  });
  it('carries every phrase ErrorView and NotFoundView show, word for word as in ar.ts', () => {
    const src = fs.readFileSync('src/components/error-view.tsx', 'utf8');
    const shown = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]);
    expect(shown.length).toBeGreaterThan(0);
    for (const k of shown) expect(ERROR_PAGE_AR[k], k).toBe(AR[k]);
    for (const [k, v] of Object.entries(ERROR_PAGE_AR)) expect(v, k).toBe(AR[k]);
  });
  it('both pages use the browser-side language root, and neither reads cookies on the server (#190)', () => {
    for (const f of ['src/app/not-found.tsx', 'src/app/global-error.tsx']) {
      const s = fs.readFileSync(f, 'utf8');
      expect(s, f).toMatch(/<ErrorLocaleRoot/);
      expect(s, f).not.toMatch(/from ['"](next\/headers|@\/lib\/i18n\/server|@\/lib\/i18n\/locale-root)['"]/);
    }
    expect(fs.readFileSync('src/app/global-error.tsx', 'utf8')).not.toMatch(/lang="en" dir="ltr"/);
  });
  it('the browser-side root does not pull in the full dictionary', () => {
    for (const f of ['src/lib/i18n/error-locale.ts', 'src/lib/i18n/error-locale-root.tsx'])
      expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/from ['"]\.\/(ar|server)['"]/);
  });
});
