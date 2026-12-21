import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// #190: a cookie or header read in the root or marketing layout makes every page dynamic,
// so the homepage's daily cache (revalidate = 86400) would do nothing. /demo is per visitor since the live
// demo (Dec 3): it shows whether you're signed in or already in a demo, so it reads the session on purpose.
const DYNAMIC = /from ['"](next\/headers|@\/lib\/i18n\/server|@\/lib\/i18n\/locale-root)['"]/;

describe('marketing pages stay static (#190)', () => {
  it.each(['src/app/layout.tsx', 'src/app/(marketing)/layout.tsx', 'src/app/(marketing)/page.tsx'])('%s reads no cookies', (f) => {
    expect(fs.readFileSync(f, 'utf8')).not.toMatch(DYNAMIC);
  });
  it('every section that shows Arabic reads the language in its own layout', () => {
    for (const f of ['src/app/app/layout.tsx', 'src/app/(auth)/layout.tsx', 'src/app/partner/layout.tsx', 'src/app/onboarding/layout.tsx', 'src/app/admin/layout.tsx', 'src/app/account/layout.tsx', 'src/app/invite/layout.tsx'])
      expect(fs.readFileSync(f, 'utf8'), f).toMatch(/<LocaleRoot>/);
  });
  it('the Arabic font applies on first paint, before <html lang> is set after load (#216 follow-up)', () => {
    // The server-rendered section wrapper carries lang="ar"; <html> stays lang="en" until HtmlLang runs.
    const css = fs.readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/\[lang='ar'\][^{]*\{[^}]*Noto Sans Arabic/);
  });
  it('the Arabic font ships with the app, so it does not depend on the device (#221)', () => {
    const css = fs.readFileSync('src/app/globals.css', 'utf8');
    expect(css).toMatch(/@import ["']@fontsource-variable\/noto-sans-arabic["']/);
    // The bundled face comes first in the Arabic stack; installed fonts are only a fallback.
    expect(css).toMatch(/\[lang='ar'\][^{]*\{\s*font-family:\s*"Noto Sans Arabic Variable",/);
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(pkg.dependencies['@fontsource-variable/noto-sans-arabic']).toBeTruthy();
  });
});
