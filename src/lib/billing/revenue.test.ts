import { describe, expect, it } from 'vitest';
import { revenueSummary } from './revenue';

describe('revenueSummary', () => {
  it('counts paying subscriptions as MRR at $99.99 plus $49.99 per extra store, and keeps trials separate', () => {
    const r = revenueSummary([
      { status: 'active', products: ['retail'], extra_locations: 1 },
      { status: 'past_due', products: ['wholesale'], extra_locations: 0, cancel_at_period_end: true },
      { status: 'trialing', products: ['retail', 'wholesale'], extra_locations: 0 },
      { status: 'canceled', products: ['retail'], extra_locations: 0 },
    ]);
    expect(r).toEqual({ mrrCents: 9999 + 4999 + 9999, paying: 2, trialing: 1, pastDue: 1, trialPipelineCents: 9999, churningCents: 9999 });
  });
});
