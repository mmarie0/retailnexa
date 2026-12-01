import { describe, expect, it, vi } from 'vitest';
import { FOUND_FRESH_SECONDS, NONE_FRESH_SECONDS, findPhotos, isFresh, upcKey, type PhotoLookupDeps } from './photo-lookup';
import type { LookupResult } from './upc-lookup';

const deps = (o: Partial<PhotoLookupDeps> & { result?: LookupResult } = {}) => ({
  cached: vi.fn(o.cached ?? (async () => null)),
  record: vi.fn(o.record ?? (async () => {})),
  gate: vi.fn(o.gate ?? (async () => ({ ok: true as const }))),
  lookup: vi.fn(o.lookup ?? (async () => o.result ?? { status: 'none' as const })),
});

describe('findPhotos (#242 audit Lows)', () => {
  it('records what UPCitemdb returned, and only that', async () => {
    const d = deps({ result: { status: 'found', images: ['https://cdn.shop.com/1.jpg'], title: null } });
    expect(await findPhotos('077120300031', d)).toEqual({ status: 'recorded', found: true, cached: false });
    expect(d.record).toHaveBeenCalledWith('077120300031', ['https://cdn.shop.com/1.jpg']);
    const n = deps();
    expect(await findPhotos('077120300031', n)).toEqual({ status: 'recorded', found: false, cached: false });
    expect(n.record).toHaveBeenCalledWith('077120300031', []);
  });
  it('reuses a recent record without calling UPCitemdb or using the pace', async () => {
    const d = deps({ cached: async () => ({ urls: ['https://a.com/x.jpg'], ageSeconds: 3600 }) });
    expect(await findPhotos('1', d)).toEqual({ status: 'recorded', found: true, cached: true });
    expect(d.gate).not.toHaveBeenCalled();
    expect(d.lookup).not.toHaveBeenCalled();
    expect(d.record).not.toHaveBeenCalled();
  });
  it('looks again once a record is old: photos after 30 days, "none found" after 1 day', () => {
    expect(isFresh({ urls: ['x'], ageSeconds: FOUND_FRESH_SECONDS - 1 })).toBe(true);
    expect(isFresh({ urls: ['x'], ageSeconds: FOUND_FRESH_SECONDS })).toBe(false);
    expect(isFresh({ urls: [], ageSeconds: NONE_FRESH_SECONDS - 1 })).toBe(true);
    expect(isFresh({ urls: [], ageSeconds: NONE_FRESH_SECONDS })).toBe(false);
  });
  it('waits or stops when the pace says so, before calling UPCitemdb', async () => {
    const w = deps({ gate: async () => ({ ok: false, wait: 15 }) });
    expect(await findPhotos('1', w)).toEqual({ status: 'wait', wait: 15 });
    const day = deps({ gate: async () => ({ ok: false, daily: true }) });
    expect(await findPhotos('1', day)).toEqual({ status: 'limit' });
    expect(w.lookup).not.toHaveBeenCalled();
    expect(day.lookup).not.toHaveBeenCalled();
  });
  it('passes on a 429 reset, and records nothing on a limit or an error', async () => {
    const l = deps({ result: { status: 'limit', retryAt: 123 } });
    expect(await findPhotos('1', l)).toEqual({ status: 'limit', retryAt: 123 });
    const e = deps({ result: { status: 'error' } });
    expect(await findPhotos('1', e)).toEqual({ status: 'error' });
    expect(l.record).not.toHaveBeenCalled();
    expect(e.record).not.toHaveBeenCalled();
  });
  it('a barcode with no usable digits uses no pace, no lookup and no record (#245 blocker)', async () => {
    for (const upc of ['N/A', '-', '000000', '', '0 00 0']) {
      const d = deps();
      expect(await findPhotos(upc, d)).toEqual({ status: 'unusable' });
      expect(d.cached).not.toHaveBeenCalled();
      expect(d.gate).not.toHaveBeenCalled();
      expect(d.lookup).not.toHaveBeenCalled();
      expect(d.record).not.toHaveBeenCalled();
    }
    expect([upcKey('0 77120 30003 1'), upcKey('000000'), upcKey('N/A'), upcKey(null)]).toEqual(['77120300031', '', '', '']);
  });
});
