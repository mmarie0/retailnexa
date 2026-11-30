import { describe, expect, it } from 'vitest';
import { pickDemo } from './pick';

describe('pickDemo (#188)', () => {
  const seeded = { id: 'a', business_type: 'retail', is_demo: true, demo_seeded_at: '2026-11-30T00:00:00Z' };
  const half = { id: 'b', business_type: 'retail', is_demo: true, demo_seeded_at: null };
  const real = { id: 'c', business_type: 'retail', is_demo: false, demo_seeded_at: null };
  it('skips a demo whose seed never finished, so a fresh one gets made', () => {
    expect(pickDemo([half, real], 'retail')).toBeUndefined();
  });
  it('uses the finished demo of the right type', () => {
    expect(pickDemo([half, seeded], 'retail')?.id).toBe('a');
    expect(pickDemo([seeded], 'wholesale')).toBeUndefined();
  });
});
