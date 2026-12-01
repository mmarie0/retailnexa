import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasMoreAtEnd, hasMoreAtStart } from './page-tabs';

describe('page tabs fade only while a tab is still hidden past the end (Sales "Categorie" Low on #235)', () => {
  it('no fade when the tabs fit', () => {
    expect(hasMoreAtEnd({ scrollWidth: 300, clientWidth: 358, scrollLeft: 0, padEnd: 32 })).toBe(false);
    expect(hasMoreAtEnd({ scrollWidth: 358, clientWidth: 358, scrollLeft: 0, padEnd: 32 })).toBe(false);
  });
  it('no fade when only the end padding is left to scroll (the last tab is fully visible)', () => {
    expect(hasMoreAtEnd({ scrollWidth: 380, clientWidth: 358, scrollLeft: 0, padEnd: 32 })).toBe(false);
    expect(hasMoreAtEnd({ scrollWidth: 500, clientWidth: 358, scrollLeft: 110, padEnd: 32 })).toBe(false);
    expect(hasMoreAtEnd({ scrollWidth: 500, clientWidth: 358, scrollLeft: 142, padEnd: 32 })).toBe(false);
  });
  it('fades while part of a tab is still past the end', () => {
    expect(hasMoreAtEnd({ scrollWidth: 420, clientWidth: 358, scrollLeft: 0, padEnd: 32 })).toBe(true);
    expect(hasMoreAtEnd({ scrollWidth: 500, clientWidth: 358, scrollLeft: 60, padEnd: 32 })).toBe(true);
  });
  it('RTL: scrollLeft runs negative and is treated by its size', () => {
    expect(hasMoreAtEnd({ scrollWidth: 500, clientWidth: 358, scrollLeft: -60, padEnd: 32 })).toBe(true);
    expect(hasMoreAtEnd({ scrollWidth: 500, clientWidth: 358, scrollLeft: -142, padEnd: 32 })).toBe(false);
  });
  it('start fade only once scrolled past the start padding, in both directions', () => {
    expect(hasMoreAtStart({ scrollLeft: 0, padStart: 4 })).toBe(false);
    expect(hasMoreAtStart({ scrollLeft: 3, padStart: 4 })).toBe(false);
    expect(hasMoreAtStart({ scrollLeft: 40, padStart: 4 })).toBe(true);
    expect(hasMoreAtStart({ scrollLeft: -40, padStart: 4 })).toBe(true);
    expect(hasMoreAtStart({ scrollLeft: 0.5, padStart: 0 })).toBe(false);
  });
  it('one watcher marks the page tabs and every pill row, at every width, and keeps them updated (#238 QA, QA S3 on d1e6d9e, #246 QA S4)', () => {
    const shell = fs.readFileSync('src/app/app/app-shell.tsx', 'utf8');
    const nav = shell.match(/<nav ref=\{tabsRef\}[\s\S]*?>/)?.[0] ?? '';
    expect(nav).toContain('data-page-tabs');
    expect(nav).not.toMatch(/mask-image/);
    expect(shell).toContain('<PillRowFades />');
    const w = fs.readFileSync('src/app/app/pill-row-fades.tsx', 'utf8');
    expect(w).toContain("EDGE_FADE_ROWS = '.pill-row, [data-page-tabs]'");
    expect(w).toMatch(/addEventListener\('scroll', onScroll/);
    expect(w).toMatch(/new ResizeObserver\(/);
    expect(w).toMatch(/new MutationObserver\(/);
    expect(w).toMatch(/toggleAttribute\('data-more-start', hasMoreAtStart/);
    expect(w).toMatch(/toggleAttribute\('data-more-end', hasMoreAtEnd/);
    const css = fs.readFileSync('src/app/globals.css', 'utf8');
    // Both edges, mirrored in Arabic, never behind a breakpoint.
    expect(css).toMatch(/\n:is\(\.pill-row, \[data-page-tabs\]\):is\(\[data-more-start\], \[data-more-end\]\) \{\n  mask-image: linear-gradient\(to right, transparent, #000 var\(--fade-start\), #000 calc\(100% - var\(--fade-end\)\), transparent\)/);
    expect(css).toMatch(/\[dir='rtl'\] :is\(\.pill-row, \[data-page-tabs\]\):is\(\[data-more-start\], \[data-more-end\]\) \{\n  mask-image: linear-gradient\(to left,/);
  });
});
