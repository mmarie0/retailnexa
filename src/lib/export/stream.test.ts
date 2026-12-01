import { describe, expect, it, vi } from 'vitest';
import { jsonObject, jsonRows, toByteStream, type PageReader, type StreamOutcome } from './stream';

// Behaves like a keyset read through PostgREST (`id > last`, limit), at most 1,000 rows per call.
const source = (n: number, calls: number[] = []): PageReader => async ({ from, to, after }) => {
  const start = after ? Number(after.id) + 1 : 0;
  calls.push(start);
  const end = Math.min(n - 1, start + (to - from), start + 999);
  return { data: Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => ({ id: start + i })), error: null };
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
    const failing: PageReader = async (pg) => (pg.from >= 1000 ? { data: null, error: new Error('boom') } : source(5000)(pg));
    const ends: StreamOutcome[] = [];
    const stream = toByteStream(jsonObject([{ key: 'rows', rows: () => jsonRows(failing, { maxPages: 10 }) }]), (e) => { ends.push(e); });
    await expect(new Response(stream).text()).rejects.toThrow('boom');
    expect(ends).toHaveLength(1);
    expect(ends[0].outcome).toBe('failed');
    expect(((ends[0] as { error: Error }).error).message).toBe('boom');
    expect(ends[0].bytes).toBeGreaterThan(0);
  });

  it('keyset pages neither skip nor repeat rows when rows are deleted during the export (#265 L2)', async () => {
    let ids = Array.from({ length: 2500 }, (_, i) => i);
    const afters: unknown[] = [];
    const read: PageReader = async ({ from, to, after }) => {
      afters.push(after?.id ?? null);
      const rows = ids.filter((id) => after == null || id > Number(after.id)).slice(0, Math.min(to - from + 1, 1000));
      return { data: rows.map((id) => ({ id })), error: null };
    };
    const gen = jsonRows(read, { maxPages: 10 });
    let text = String((await gen.next()).value);
    // Ten rows already written are deleted. Offset paging would now start page 3 ten rows late and skip 2000–2009.
    ids = ids.filter((id) => id < 10 || id >= 20);
    for await (const c of gen) text += c;
    const out = JSON.parse(text).map((r: { id: number }) => r.id);
    expect(out).toEqual(Array.from({ length: 2500 }, (_, i) => i));
    // The cursor passed to each read is the last row of the page before.
    expect(afters).toEqual([null, 999, 1999]);
  });

  it('reports how the stream ended exactly once: complete with its byte count, or cancelled (#265 L1)', async () => {
    const ends: StreamOutcome[] = [];
    const text = await new Response(toByteStream(jsonObject([{ key: 'rows', rows: () => jsonRows(source(1500), { maxPages: 5 }) }]), (e) => { ends.push(e); })).text();
    expect(ends).toEqual([{ outcome: 'complete', bytes: new TextEncoder().encode(text).byteLength }]);

    const cancelled: StreamOutcome[] = [];
    const reader = toByteStream(jsonObject([{ key: 'rows', rows: () => jsonRows(source(10_000), { maxPages: 50 }) }]), (e) => { cancelled.push(e); }).getReader();
    await reader.read();
    await reader.cancel();
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0].outcome).toBe('cancelled');
  });

  it('a failing end hook never breaks the download', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const text = await new Response(toByteStream(jsonObject([{ key: 'a', value: 1 }]), () => { throw new Error('log down'); })).text();
    expect(JSON.parse(text)).toEqual({ a: 1 });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});
