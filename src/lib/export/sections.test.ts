import { describe, expect, it } from 'vitest';
import { ROLE_DEFAULTS, type Permission } from '@/lib/auth/permissions';
import { COMMISSION_PERMS, COST_PERMS, EXPORT_SECTIONS, SECTION_PAGES, allowedSection, exportNote, keysetColumn, pagedCosts, withCost } from './sections';

const has = (role: keyof typeof ROLE_DEFAULTS) => (p: Permission) => ROLE_DEFAULTS[role].includes(p);

describe('export sections (D5)', () => {
  it('keys are unique and each sort ends on a unique column', () => {
    expect(new Set(EXPORT_SECTIONS.map((s) => s.key)).size).toBe(EXPORT_SECTIONS.length);
    for (const s of EXPORT_SECTIONS) {
      expect(['id', 'employee_id', 'organization_id', 'permission', 'location_id'], s.key).toContain(s.order.at(-1));
      expect(s.columns, s.key).not.toMatch(/organization_id|\*/);
    }
  });

  it('every section is read by keyset except the small tables with no one-column key (#265 L2)', () => {
    const offset = EXPORT_SECTIONS.filter((s) => !keysetColumn(s.columns, s.order)).map((s) => s.key).sort();
    expect(offset).toEqual(['member_locations', 'member_permission_overrides', 'staff_settings', 'wholesale_settings']);
    expect(keysetColumn('id, name', ['id'])).toBe('id');
    expect(keysetColumn('id, name', ['name', 'id'])).toBeNull();
    expect(keysetColumn('name', ['organization_id'])).toBeNull();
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

  // A stub that behaves like PostgREST with `id > after` and a limit (at most 1,000 rows per call).
  const id = (k: number) => `i${String(k).padStart(6, '0')}`;
  const costSource = (n: number, calls: (string | null)[] = []) => async (after: string | null, limit: number) => {
    calls.push(after);
    const start = after == null ? 0 : Number(after.slice(1)) + 1;
    const count = Math.max(0, Math.min(n - start, limit, 1000));
    return { data: Array.from({ length: count }, (_, i) => ({ id: id(start + i), cost_cents: start + i })), error: null };
  };

  it('pages item/order costs by id, so rows past the first 1,000 still get their cost (Auditor #262, #265)', async () => {
    const calls: (string | null)[] = [];
    const c = await pagedCosts(costSource(2500, calls));
    const rows = Array.from({ length: 2500 }, (_, k) => c.add({ id: id(k) }));
    expect(c.truncated).toBe(false);
    expect(rows.filter((x) => x.cost_cents === null)).toEqual([]);
    expect(rows[2499].cost_cents).toBe(2499);
    expect(c.add({ id: 'missing' }).cost_cents).toBeNull();
    expect(calls).toEqual([null, id(999), id(1999)]);
  });

  it('pagedCosts is cut off only when another row exists past the cap', async () => {
    expect((await pagedCosts(costSource(SECTION_PAGES * 1000))).truncated).toBe(false);
    expect((await pagedCosts(costSource(SECTION_PAGES * 1000 + 1))).truncated).toBe(true);
  });

  it('pagedCosts throws read errors', async () => {
    await expect(pagedCosts(async () => ({ data: null, error: new Error('nope') }))).rejects.toThrow('nope');
  });

  it('the note names cut-off sections (#263) and stays plain when nothing was cut', () => {
    expect(exportNote([])).not.toMatch(/INCOMPLETE/);
    expect(exportNote(['shifts', 'audit_log'])).toMatch(/INCOMPLETE.*audit_log, shifts/);
  });
});
