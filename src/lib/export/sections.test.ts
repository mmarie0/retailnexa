import { describe, expect, it } from 'vitest';
import { ROLE_DEFAULTS, type Permission } from '@/lib/auth/permissions';
import { COMMISSION_PERMS, COST_PERMS, EXPORT_SECTIONS, allowedSection, withCost } from './sections';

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
});
