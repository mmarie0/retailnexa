import { describe, expect, it } from 'vitest';
import { jsonObject, jsonRows, toByteStream, type PageReader } from './stream';

// Behaves like PostgREST: at most 1,000 rows per call, whatever range is asked for.
const source = (n: number, calls: number[] = []): PageReader => async (a, b) => {
  calls.push(a);
  const to = Math.min(n - 1, b, a + 999);
  return { data: Array.from({ length: Math.max(0, to - a + 1) }, (_, i) => ({ id: a + i })), error: null };
};

async function collect(gen: AsyncGenerator<string>) {
  let s = '';
  for await (const c of gen) s += c;
  return s;
}

describe('streamed export (#264)', () => {
  it('writes rows as a JSON array, one per line, and an empty section as []', async () => {
    expect(JSON.parse(await collect(jsonRows(source(3), { maxPages: 5 })))).toEqual([{ id: 0 }, { id: 1 }, { id: 2 }]);
    expect(await collect(jsonRows(source(3), { maxPages: 5 }))).toBe('[\n    {"id":0},\n    {"id":1},\n    {"id":2}\n  ]');
    expect(await collect(jsonRows(source(0), { maxPages: 5 }))).toBe('[]');
  });

  it('marks a section cut off only when rows exist past the cap (same rule as pageAll, #263)', async () => {
    let cut = 0;
    const over = JSON.parse(await collect(jsonRows(source(2001), { maxPages: 2, onTruncated: () => cut++ })));
    expect(over).toHaveLength(2000);
    expect(cut).toBe(1);
    cut = 0;
    const exact = JSON.parse(await collect(jsonRows(source(2000), { maxPages: 2, onTruncated: () => cut++ })));
    expect(exact).toHaveLength(2000);
    expect(cut).toBe(0);
  });

  it('maps and counts each row as it is written', async () => {
    let total = 0;
    const rows = JSON.parse(await collect(jsonRows(source(2500), { maxPages: 5, map: (r) => ({ ...r, x: 1 }), onRow: (r) => { total += Number(r.id); } })));
    expect(rows[2499]).toEqual({ id: 2499, x: 1 });
    expect(total).toBe((2499 * 2500) / 2);
  });

  it('reads at most one page ahead of what the client has taken', async () => {
    const calls: number[] = [];
    const gen = jsonRows(source(10_000, calls), { maxPages: 50 });
    await gen.next();
    expect(calls).toEqual([0, 1000]);
    await gen.next();
    expect(calls).toEqual([0, 1000, 2000]);
    await gen.return(undefined);
  });

  it('builds an object whose later parts can use what earlier parts saw', async () => {
    let n = 0;
    async function* parts() {
      yield { key: 'a', value: { b: [1, 2] } };
      yield { key: 'rows', rows: () => jsonRows(source(1500), { maxPages: 5, onRow: () => { n++; } }) };
      yield { key: 'none', value: null };
      yield { key: 'count', value: n };
    }
    const out = JSON.parse(await collect(jsonObject(parts())));
    expect(Object.keys(out)).toEqual(['a', 'rows', 'none', 'count']);
    expect(out.rows).toHaveLength(1500);
    expect(out.count).toBe(1500);
    expect(out.none).toBeNull();
    expect(JSON.parse(await collect(jsonObject([])))).toEqual({});
  });

  it('a read that fails part-way errors the byte stream instead of ending a file that looks complete', async () => {
    const failing: PageReader = async (a) => (a >= 1000 ? { data: null, error: new Error('boom') } : source(5000)(a, a + 999));
    let logged: unknown = null;
    const stream = toByteStream(jsonObject([{ key: 'rows', rows: () => jsonRows(failing, { maxPages: 10 }) }]), (e) => { logged = e; });
    await expect(new Response(stream).text()).rejects.toThrow('boom');
    expect((logged as Error).message).toBe('boom');
  });
});
