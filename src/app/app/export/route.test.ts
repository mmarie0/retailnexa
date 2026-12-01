import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLE_DEFAULTS, type Permission } from '@/lib/auth/permissions';

/**
 * #264: runs the real export route against a stand-in for the Supabase client that behaves like PostgREST
 * (at most 1,000 rows per read, honours range()), with a 50,001-item catalog. Proves the response is streamed in
 * small chunks, is larger than Vercel's 4.5 MB non-streamed cap, parses as one JSON file with every item and its
 * cost, and keeps the role gates.
 */

const ITEMS = 50_001;
const VERCEL_NON_STREAMED_CAP = 4.5 * 1024 * 1024;

const item = (i: number) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  name: `Argan oil leave-in conditioner ${String(i).padStart(5, '0')}`, sku: `SKU-${i}`, upc: String(10_000_000_000 + i),
  brand: 'Brand', category: 'Hair care', subcategory: 'Conditioner', vendor: 'Vendor', bin: `A-${i % 100}`, unit: 'each',
  price_cents: 1299, case_pack: 12, reorder_at: 6, reorder_qty: 24, qty: 40, is_active: true, image_path: null, sort_order: i,
  created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z',
});

const state = {
  perms: new Set<Permission>(),
  reads: [] as string[],
  audit: [] as { action: string; metadata: Record<string, unknown> }[],
  allow: true,
  limits: [] as string[],
};

// Minimal PostgREST-like query: select/eq/order/in are recorded and ignored; gt() filters (rows are already in id
// order), range() and limit() slice, at most 1,000 rows.
function query(table: string, rows: () => Record<string, unknown>[]) {
  let from = 0;
  let to = 999;
  let single = false;
  let gt: [string, unknown] | null = null;
  const q = {
    select: () => q, eq: () => q, order: () => q, in: () => q,
    gt: (col: string, v: unknown) => { gt = [col, v]; return q; },
    range: (a: number, b: number) => { from = a; to = b; return q; },
    limit: (n: number) => { from = 0; to = n - 1; return q; },
    single: () => { single = true; return q; }, maybeSingle: () => { single = true; return q; },
    then: (resolve: (v: unknown) => void) => {
      state.reads.push(table);
      let all = rows();
      if (single) return resolve({ data: all[0] ?? null, error: null });
      if (gt) {
        const [col, v] = gt;
        // Rows are in id order, so the first row past the cursor is found by binary search (like an index).
        let lo = 0;
        let hi = all.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (String(all[mid][col]) > String(v)) hi = mid; else lo = mid + 1; }
        all = all.slice(lo, lo + 1000);
      }
      return resolve({ data: all.slice(from, Math.min(to, from + 999) + 1), error: null });
    },
  };
  return q;
}

const tables: Record<string, () => Record<string, unknown>[]> = {
  organizations: () => [{ id: 'org-1', name: 'Glow Beauty Supply' }],
  memberships: () => [{ id: 'm1', user_id: 'u1', role: 'owner', status: 'active' }],
  profiles: () => [{ id: 'u1', email: 'owner@example.test', full_name: 'Owner' }],
  items: (() => { const all = Array.from({ length: ITEMS }, (_, i) => item(i)); return () => all; })(),
};
const rpcs: Record<string, () => Record<string, unknown>[]> = {
  // Cost comes back in id order, not the catalog's name order, as from item_costs().
  item_costs: (() => { const all = Array.from({ length: ITEMS }, (_, i) => ({ id: item(i).id, cost_cents: 500 + (i % 300) })); return () => all; })(),
  order_costs: () => [],
  sales_rep_details: () => [{ id: 'rep-1', rate_pct: 5 }],
};

vi.mock('@/lib/auth/context', () => ({
  getOrgContext: async () => ({ org: { id: 'org-1', name: 'Glow Beauty Supply' }, user: { id: 'u1' }, permissions: state.perms, access: { canExport: true } }),
  can: (ctx: { permissions: Set<Permission> }, p: Permission) => ctx.permissions.has(p),
  getSupabase: async () => ({
    from: (t: string) => query(t, tables[t] ?? (() => [])),
    rpc: (name: string) => query(`rpc:${name}`, rpcs[name] ?? (() => [])),
  }),
}));
vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: () => ({ from: () => ({ insert: async (row: (typeof state.audit)[number]) => { state.audit.push(row); return { error: null }; } }) }),
}));
vi.mock('@/lib/request', () => ({
  rateLimit: async (bucket: string) => { state.limits.push(bucket); return state.allow; },
}));

const { GET } = await import('./route');
const req = () => new Request('https://retailnexa.test/app/export');

async function download() {
  const res = await GET(req());
  const reader = res.body!.getReader();
  const dec = new TextDecoder();
  let text = '';
  let bytes = 0;
  let chunks = 0;
  let biggest = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks++;
    bytes += value.byteLength;
    biggest = Math.max(biggest, value.byteLength);
    text += dec.decode(value, { stream: true });
  }
  return { res, text, bytes, chunks, biggest };
}

describe('GET /app/export streams (#264)', () => {
  beforeEach(() => {
    state.reads = [];
    state.audit = [];
    state.limits = [];
    state.allow = true;
    vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  it('a 50,001-item catalog downloads as one valid file well past 4.5 MB, in small chunks, with every cost', async () => {
    state.perms = new Set(ROLE_DEFAULTS.owner);
    const { res, text, bytes, chunks, biggest } = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="retailnexa-glow-beauty-supply-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(res.headers.get('content-length')).toBeNull();

    expect(bytes).toBeGreaterThan(VERCEL_NON_STREAMED_CAP * 2);
    // Never the whole file in one piece: one page of rows at most.
    expect(biggest).toBeLessThan(512 * 1024);
    expect(chunks).toBeGreaterThan(50);

    const file = JSON.parse(text);
    expect(file.format).toBe('retailnexa-export');
    expect(file.items).toHaveLength(ITEMS);
    expect(file.items.filter((r: { cost_cents: unknown }) => r.cost_cents === null)).toEqual([]);
    expect(file.items[ITEMS - 1]).toMatchObject({ sku: `SKU-${ITEMS - 1}`, cost_cents: 500 + ((ITEMS - 1) % 300) });
    expect(file.truncated).toEqual({});
    expect(file.note).not.toMatch(/INCOMPLETE/);
    expect(file.sales_reps).toEqual([{ id: 'rep-1', rate_pct: 5 }]);
    expect(file.team[0]).toMatchObject({ role: 'owner', email: 'owner@example.test' });
    expect(Object.keys(file).slice(-2)).toEqual(['truncated', 'note']);
    // Read in 1,000-row pages, plus the 51 cost pages.
    expect(state.reads.filter((t) => t === 'items')).toHaveLength(51);
    expect(state.reads.filter((t) => t === 'rpc:item_costs')).toHaveLength(51);
    // #265 L1: one row when it starts, one when it ends, saying how it ended.
    expect(state.audit.map((a) => a.action)).toEqual(['data.export_started', 'data.exported']);
    expect(state.audit[1].metadata).toMatchObject({ ok: true, outcome: 'complete', bytes, truncated: [] });
    // #265 L3: limited per person.
    expect(state.limits).toEqual(['export:user:u1']);
  }, 60_000);

  it('a cancelled download is logged as cancelled, not as a finished export (#265 L1)', async () => {
    state.perms = new Set<Permission>(['data.export', 'inventory.view']);
    const res = await GET(req());
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(state.audit.map((a) => a.action)).toEqual(['data.export_started', 'data.exported']);
    expect(state.audit[1].metadata).toMatchObject({ ok: false, outcome: 'cancelled' });
  });

  it('too many exports by one person go back to the export page with a notice, before reading or logging (#265 L3)', async () => {
    state.perms = new Set(ROLE_DEFAULTS.owner);
    state.allow = false;
    const res = await GET(req());
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://retailnexa.test/app/settings/export?busy=1');
    expect(state.reads).toEqual([]);
    expect(state.audit).toEqual([]);
  });

  it('a role without wholesale access gets null for items and never reads cost or rep rates', async () => {
    state.perms = new Set(ROLE_DEFAULTS.viewer.filter((p) => p !== 'inventory.view'));
    state.perms.add('data.export');
    const { text } = await download();
    const file = JSON.parse(text);
    expect(file.items).toBeNull();
    expect(file.sales_reps).toBeNull();
    expect(state.reads).not.toContain('items');
    expect(state.reads).not.toContain('rpc:item_costs');
    expect(state.reads).not.toContain('rpc:sales_rep_details');
  });

  it('a role that sees the catalog but not cost gets items without cost_cents', async () => {
    state.perms = new Set<Permission>(['data.export', 'inventory.view']);
    const { text } = await download();
    const file = JSON.parse(text);
    expect(file.items).toHaveLength(ITEMS);
    expect(file.items[0]).not.toHaveProperty('cost_cents');
    expect(state.reads).not.toContain('rpc:item_costs');
  }, 60_000);

  it('refuses without data.export, before reading anything', async () => {
    state.perms = new Set<Permission>(['inventory.view']);
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(state.reads).toEqual([]);
    expect(state.limits).toEqual([]);
  });
});
