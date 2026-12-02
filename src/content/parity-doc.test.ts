import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLANS } from '@/lib/billing/plans';
import { ACCOUNTING_FEATURES, PLATFORM_FEATURES, RETAIL_FEATURES, WHOLESALE_FEATURES } from './features';

// #120: every feature the marketing pages show as not built yet must have a row,
// with an open tracking issue or an owner decision, in docs/FEATURE_PARITY.md.
const doc = readFileSync('docs/FEATURE_PARITY.md', 'utf8');
const section = (heading: string) => {
  const start = doc.indexOf(heading);
  expect(start, heading).toBeGreaterThan(-1);
  const end = doc.indexOf('\n## ', start + heading.length);
  return doc.slice(start, end === -1 ? undefined : end);
};
const comingSoon = section('## "Coming soon" and "In development" on the marketing pages');
const rowFor = (text: string) => comingSoon.split('\n').find((line) => line.startsWith('|') && line.includes(text));
const tracked = (row: string | undefined) => !!row && /\| (#\d+|Owner decision)[^|]*\|\s*$/.test(row);

describe('FEATURE_PARITY.md tracks every unbuilt marketing item (#120)', () => {
  it('has a tracked row for each "(coming soon)" line on the pricing page', () => {
    const lines = Object.values(PLANS).flatMap((p) => p.includes).filter((l) => l.endsWith('(coming soon)'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of new Set(lines)) expect(tracked(rowFor(line)), line).toBe(true);
  });

  it('has a tracked row for each In development feature', () => {
    const all = [...RETAIL_FEATURES, ...WHOLESALE_FEATURES, ...ACCOUNTING_FEATURES, ...PLATFORM_FEATURES];
    const inDev = all.filter((f) => f.status === 'in_development');
    expect(inDev.length).toBeGreaterThan(0);
    for (const f of inDev) expect(tracked(rowFor(f.title)), f.title).toBe(true);
  });

  it('points no old-spec row only at a closed #81–#92 issue', () => {
    const rows = section("## Old-spec features not on the owner's 16-item list (#120)")
      .split('\n').filter((l) => l.startsWith('| ') && !l.startsWith('| Old spec') && !l.startsWith('|---'));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      const cells = row.split('|').map((c) => c.trim());
      const [, , , state, trackedIn] = cells;
      expect(state, row).toMatch(/^(Shipped|After launch|Owner decision|Excluded \(owner\))/);
      if (!state.startsWith('Excluded')) expect(trackedIn, row).toMatch(/#(2\d\d|\d{4,})/);
    }
  });
});
