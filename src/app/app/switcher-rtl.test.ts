import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// #222: in Arabic, a Latin business name in the Menu lost its start ("usiness 2026-11-10").
// dir="auto" lays each name out in its own direction, so clipping happens at the name's end.
describe('business name in the Menu reads from its start in RTL (#222)', () => {
  it('the switcher select and options use dir="auto", take the free width, and the Go button never shrinks', () => {
    const src = fs.readFileSync('src/app/app/layout.tsx', 'utf8');
    expect(src).toMatch(/<Select name="org"[^>]*dir="auto"[^>]*className="[^"]*min-w-0 flex-1/);
    expect(src).toMatch(/<option key=\{o\.id\} value=\{o\.id\} dir="auto">/);
    expect(src).toMatch(/cx\(buttonClass\('secondary', 'sm'\), 'shrink-0'\)\}>\{t\('Go'\)\}/);
  });
  it('the current business name above it uses dir="auto"', () => {
    expect(fs.readFileSync('src/app/app/app-shell.tsx', 'utf8')).toMatch(/<p dir="auto" className="truncate text-start font-bold">\{orgName\}<\/p>/);
  });
});
