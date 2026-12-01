import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stableT } from './stable-t';

describe('stableT (#250)', () => {
  it('keeps the same t() when a refresh sends the same words as a new object', () => {
    const first = stableT('ar', { Hello: 'مرحبا', Bye: 'وداعا' });
    const again = stableT('ar', { Hello: 'مرحبا', Bye: 'وداعا' });
    expect(again).toBe(first);
    expect(again('Hello')).toBe('مرحبا');
  });

  it('builds a new t() when the words change', () => {
    const before = stableT('ar', { Hello: 'مرحبا' });
    const after = stableT('ar', { Hello: 'أهلا' });
    expect(after).not.toBe(before);
    expect(after('Hello')).toBe('أهلا');
    const added = stableT('ar', { Hello: 'أهلا', Bye: 'وداعا' });
    expect(added).not.toBe(after);
  });

  it('keeps English stable and separate from Arabic', () => {
    const en = stableT('en', null);
    expect(stableT('en', null)).toBe(en);
    expect(en('Hello')).toBe('Hello');
    expect(stableT('ar', { Hello: 'مرحبا' })).not.toBe(en);
  });

  it('the 2FA setup effect does not list t, so a language refresh cannot start a new setup', () => {
    const src = readFileSync(new URL('../../app/admin/mfa/mfa-client.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/\}, \[mode, attempt\]\);/);
    expect(src).not.toMatch(/\[mode, attempt, t\]/);
  });
});
