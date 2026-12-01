import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FAB } from './nav';

// Every source file under a page's folder (the page and its own components), not its sub-pages.
function pageSources(dir: string): string {
  return readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('.test.ts') && statSync(join(dir, f)).isFile())
    .map((f) => readFileSync(join(dir, f), 'utf8'))
    .join('\n');
}

describe('floating add button targets (#137)', () => {
  it('every "#anchor" the add button links to exists on that page', () => {
    for (const [key, fab] of Object.entries(FAB)) {
      if (!fab) continue;
      const [path, hash] = fab.href.split('#');
      if (!hash) continue;
      const dir = join(process.cwd(), 'src/app', path); // /app/vendors → src/app/app/vendors
      const src = pageSources(dir);
      expect(src, `${key}: ${fab.href}`).toMatch(new RegExp(`id=(?:"${hash}"|\\{'${hash}'\\}|\\{"${hash}"\\})`));
    }
  });

  it('a page with its own phone add button hides the floating one only below sm', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8');
    expect(css).toMatch(/@media \(width < 40rem\) \{\s*body:has\(main \[data-fab-inline\]\) \[data-fab\]/);
    const vendors = readFileSync(join(process.cwd(), 'src/app/app/vendors/page.tsx'), 'utf8');
    expect(vendors).toMatch(/href="#add" data-fab-inline className="[^"]*\bsm:hidden\b/);
  });
});
