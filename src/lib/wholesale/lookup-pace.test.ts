import { describe, expect, it } from 'vitest';
import { LOOKUP_GAP_MS, LOOKUPS_PER_MINUTE, nextWait } from './lookup-pace';

describe('photo search pacing (#238 L3)', () => {
  it('stays under the free plan’s 6 a minute', () => {
    expect(LOOKUPS_PER_MINUTE).toBeLessThan(6);
    expect(60_000 / LOOKUP_GAP_MS).toBeLessThanOrEqual(LOOKUPS_PER_MINUTE);
  });
  it('spaces lookups 12 seconds apart from the start of the last one', () => {
    expect(nextWait({ ok: true, looked: 1, left: 5 }, 1_000 + 2_000, 1_000)).toBe(10_000);
    expect(nextWait({ ok: true, looked: 1, left: 5 }, 1_000 + 20_000, 1_000)).toBe(0);
  });
  it('moves on quickly after a result from our own record', () => {
    expect(nextWait({ ok: true, looked: 1, left: 5, cached: true }, 1_200, 1_000)).toBe(800);
  });
  it('waits when the server says it’s too soon', () => {
    expect(nextWait({ ok: true, looked: 0, left: 5, wait: 15 }, 0, 0)).toBe(15_000);
    expect(nextWait({ ok: true, looked: 0, left: 5, wait: 3 }, 0, 0)).toBe(LOOKUP_GAP_MS);
  });
  it('after a 429, waits for a near reset and stops for a far one or an unknown one', () => {
    expect(nextWait({ ok: false, limit: true, retryAt: 40_000 }, 0, 0)).toBe(41_000);
    expect(nextWait({ ok: false, limit: true, retryAt: 5_000 }, 0, 0)).toBe(LOOKUP_GAP_MS + 1000);
    expect(nextWait({ ok: false, limit: true, retryAt: 3_600_000 }, 0, 0)).toBeNull();
    expect(nextWait({ ok: false, limit: true }, 0, 0)).toBeNull();
  });
  it('stops when done, on an error, or when nothing could be looked up', () => {
    expect(nextWait({ ok: true, looked: 1, left: 0 }, 0, 0)).toBeNull();
    expect(nextWait({ ok: false, looked: 0, left: 3 }, 0, 0)).toBeNull();
    expect(nextWait({ ok: true, looked: 0, left: 3 }, 0, 0)).toBeNull();
  });
});
