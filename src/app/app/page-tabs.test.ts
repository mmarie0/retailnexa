import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasMoreAtEnd } from './page-tabs';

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
  it('the app shell only applies the fade mask behind data-more-end, at every width (#238 QA: Selling clipped at 1280), and keeps it updated', () => {
    const src = fs.readFileSync('src/app/app/app-shell.tsx', 'utf8');
    const nav = src.match(/<nav ref=\{tabsRef\}[\s\S]*?>/)?.[0] ?? '';
    expect(nav).toContain('data-more-end={moreEnd || undefined}');
    expect(nav).toMatch(/ data-more-end:\[mask-image:linear-gradient\(to_right,/);
    expect(nav).toMatch(/ data-more-end:rtl:\[mask-image:linear-gradient\(to_left,/);
    expect(nav).not.toMatch(/(max-sm|sm|md|lg):(data-more-end:)?(rtl:)?\[mask-image/);
    expect(nav).not.toMatch(/ (rtl:)?\[mask-image/);
    expect(src).toMatch(/addEventListener\('scroll', update/);
    expect(src).toMatch(/new ResizeObserver\(update\)/);
  });
});
