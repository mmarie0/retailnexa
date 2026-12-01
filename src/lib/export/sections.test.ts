import { describe, expect, it } from 'vitest';
import { ROLE_DEFAULTS, type Permission } from '@/lib/auth/permissions';
import { COMMISSION_PERMS, COST_PERMS, EXPORT_SECTIONS, allowedSection, exportNote, withCost, withPagedCost } from './sections';

const has = (role: keyof typeof ROLE_DEFAULTS) => (p: Permission) => ROLE_DEFAULTS[role].includes(p);

describe('export sections (D5)', () => {
  it('keys are unique and each sort ends on a unique column', () => {
    expect(new Set(EXPORT_SECTIONS.map((s) => s.key)).size).toBe(EXPORT_SECTIONS.length);
    for (const s of EXPORT_SECTIONS) {
      expect(['id', 'employee_id', 'organization_id', 'permission', 'location_id'], s.key).toContain(s.order.at(-1));
      expect(s.columns, s.key).not.toMatch(/organization_id|\*/);
    }
  });

  it('never selects cost on items or orders, or rep rates from sales_reps', () => {
    for (const s of EXPORT_SECTIONS) {
      if (['items', 'sales_orders', 'sales_order_lines'].includes(s.table)) expect(s.columns, s.key).not.toMatch(/cost/);
      expect(s.table).not.toBe('sales_reps');
    }
  });

  it('commission is the owner’s by default; admins and accountants get none', () => {
    expect(allowedSection({ perms: COMMISSION_PERMS }, has('owner'))).toBe(true);
    for (const r of ['admin', 'accountant', 'manager', 'viewer'] as const) expect(allowedSection({ perms: COMMISSION_PERMS }, has(r)), r).toBe(false);
    expect(allowedSection({ perms: COST_PERMS }, has('viewer'))).toBe(false);
    expect(allowedSection({ perms: COST_PERMS }, has('accountant'))).toBe(true);
  });

  it('withCost adds cost by id and leaves the rest null', () => {
    expect(withCost([{ id: 'a', n: 1 }, { id: 'b', n: 2 }], [{ id: 'a', cost_cents: '250' }])).toEqual([
      { id: 'a', n: 1, cost_cents: 250 },
      { id: 'b', n: 2, cost_cents: null },
    ]);
    expect(withCost([{ id: 'a' }], null)).toEqual([{ id: 'a', cost_cents: null }]);
  });

  // A stub that behaves like PostgREST: at most 1,000 rows per call, whatever range is asked for.
  const costSource = (n: number, calls: [number, number][] = []) => async (a: number, b: number) => {
    calls.push([a, b]);
    const to = Math.min(n - 1, b, a + 999);
    return { data: Array.from({ length: Math.max(0, to - a + 1) }, (_, i) => ({ id: `i${a + i}`, cost_cents: a + i })), error: null };
  };

  it('pages item/order costs, so rows past the first 1,000 still get their cost (Auditor #262)', async () => {
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `i${i}` }));
    const calls: [number, number][] = [];
    const r = await withPagedCost(rows, costSource(2500, calls));
    expect(r.truncated).toBe(false);
    expect(r.rows!.filter((x) => x.cost_cents === null)).toEqual([]);
    expect(r.rows![2499].cost_cents).toBe(2499);
    expect(calls.map((c) => c[0])).toEqual([0, 1000, 2000]);
  });

  it('withPagedCost skips the read when the section is hidden and throws read errors', async () => {
    const calls: [number, number][] = [];
    expect(await withPagedCost(null, costSource(10, calls))).toEqual({ rows: null, truncated: false });
    expect(calls).toEqual([]);
    await expect(withPagedCost([{ id: 'a' }], async () => ({ data: null, error: new Error('nope') }))).rejects.toThrow('nope');
  });

  it('the note names cut-off sections (#263) and stays plain when nothing was cut', () => {
    expect(exportNote([])).not.toMatch(/INCOMPLETE/);
    expect(exportNote(['shifts', 'audit_log'])).toMatch(/INCOMPLETE.*audit_log, shifts/);
  });
});
