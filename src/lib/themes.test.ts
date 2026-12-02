import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { THEMES, themeFrom } from './themes';

const count = (mode: 'light' | 'dark') => THEMES.filter((t) => t.mode === mode).length;

describe('theme list', () => {
  it('has 12 light and 6 dark themes, 18 in all', () => {
    expect(count('light')).toBe(12);
    expect(count('dark')).toBe(6);
    expect(THEMES.length).toBe(18);
  });

  it('uses each id once', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
  });

  it('falls back to Sky for anything unknown', () => {
    expect(themeFrom('ocean')).toBe('ocean');
    expect(themeFrom('nope')).toBe('sky');
    expect(themeFrom(undefined)).toBe('sky');
  });

  it('the Appearance page note matches the real counts', () => {
    const page = readFileSync(join(process.cwd(), 'src/app/app/settings/appearance/page.tsx'), 'utf8');
    expect(page).toContain(`${count('light')} light and ${count('dark')} dark`);
  });
});
