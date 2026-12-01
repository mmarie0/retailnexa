/**
 * #264: the export is written as a stream, page by page, instead of one JSON.stringify of everything.
 *
 * Vercel refuses a non-streamed function response over 4.5 MB (FUNCTION_RESPONSE_PAYLOAD_TOO_LARGE), which a
 * normal ~8,000-SKU catalog already passes. Streamed responses don't have that cap; they are bounded by the
 * function's max duration instead. Streaming also keeps memory to about two pages of rows at a time.
 *
 * Rows are written one per line (compact JSON per row), so the file is still easy to read and diff.
 */

type Row = Record<string, unknown>;

/**
 * One page to read. `after` is the last row of the previous page (null on the first page): keyset readers ask for
 * rows whose unique key is greater than `after`'s, so rows added or removed during a long export can't make a later
 * page skip or repeat a row (#265 L2). `from`/`to` are the offset range, for the few readers that still need it.
 */
export type Page = { from: number; to: number; after: Row | null };
export type PageReader = (page: Page) => PromiseLike<{ data: unknown; error: unknown }>;

export const PAGE_ROWS = 1000;

export type RowsOptions = {
  /** Pages of 1,000 rows to read at most; past that the section is marked cut off (#263). */
  maxPages: number;
  /** Change a row before it's written (e.g. add cost_cents). */
  map?: (row: Row) => Row;
  /** Sees every written row (e.g. to total journal lines). */
  onRow?: (row: Row) => void;
  /** Called once if the section reached maxPages and more rows exist. */
  onTruncated?: () => void;
};

/**
 * Same paging and cut-off rule as pageAll(): stop on a short page; after maxPages read one more row, so a source
 * that is an exact multiple of the cap isn't reported as cut off. The next page is requested while the current one
 * is being written, so a big section isn't 50 strictly sequential round trips plus the write time.
 */
export async function* jsonRows(read: PageReader, { maxPages, map, onRow, onTruncated }: RowsOptions): AsyncGenerator<string> {
  const fetchPage = async (p: number, after: Row | null) => {
    const { data, error } = await read({ from: p * PAGE_ROWS, to: p * PAGE_ROWS + PAGE_ROWS - 1, after });
    if (error) throw error;
    return (data ?? []) as Row[];
  };
  let written = 0;
  let next: Promise<Row[]> | null = fetchPage(0, null);
  for (let p = 0; next; p++) {
    const rows: Row[] = await next;
    // The cursor is the raw row as read (before `map`), so a keyset reader always sees its own key column.
    const last = rows.at(-1) ?? null;
    next = rows.length === PAGE_ROWS && p + 1 < maxPages ? fetchPage(p + 1, last) : null;
    // Don't leave an unhandled rejection behind if the consumer stops early; the error is rethrown when awaited.
    next?.catch(() => {});
    let chunk = '';
    for (const r of rows) {
      const row = map ? map(r) : r;
      onRow?.(row);
      chunk += `${written === 0 ? '[' : ','}\n    ${JSON.stringify(row)}`;
      written++;
    }
    if (chunk) yield chunk;
    if (rows.length === PAGE_ROWS && p + 1 === maxPages) {
      const { data, error } = await read({ from: maxPages * PAGE_ROWS, to: maxPages * PAGE_ROWS, after: last });
      if (error) throw error;
      if (((data ?? []) as Row[]).length > 0) onTruncated?.();
    }
  }
  yield written === 0 ? '[]' : '\n  ]';
}

/** A value in the export: written whole (small things), as paged rows, or null when the role can't see it. */
export type ExportPart =
  | { key: string; value: unknown }
  | { key: string; rows: () => AsyncGenerator<string> };

/**
 * The whole file. `parts` is consumed lazily, so a part can depend on what earlier parts saw (journal totals after
 * the journal lines; the cut-off list at the end, once every section has been read).
 */
export async function* jsonObject(parts: Iterable<ExportPart> | AsyncIterable<ExportPart>): AsyncGenerator<string> {
  let first = true;
  for await (const part of parts) {
    yield `${first ? '{' : ','}\n  ${JSON.stringify(part.key)}: `;
    first = false;
    if ('rows' in part) yield* part.rows();
    else yield JSON.stringify(part.value ?? null, null, 2).replace(/\n/g, '\n  ');
  }
  yield first ? '{}\n' : '\n}\n';
}

/** How a streamed download ended: every byte sent, a read failed part-way, or the client went away. */
export type StreamOutcome = { outcome: 'complete'; bytes: number } | { outcome: 'failed'; bytes: number; error: unknown } | { outcome: 'cancelled'; bytes: number };

/**
 * A byte stream that pulls from the generator only as fast as the client reads (backpressure). If a read fails
 * part-way, the stream errors, so the download fails visibly instead of saving a file that looks complete.
 *
 * `onEnd` runs exactly once, when the stream finishes, fails or is cancelled (#265 L1: the export is logged when it
 * ends, not only when it starts). It is awaited before the stream closes, so on a serverless function the log is
 * written before the response finishes. It must not throw; if it does, the error is only logged.
 */
export function toByteStream(chunks: AsyncGenerator<string>, onEnd?: (end: StreamOutcome) => void | Promise<void>): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  let bytes = 0;
  let ended = false;
  const end = async (e: StreamOutcome) => {
    if (ended) return;
    ended = true;
    try {
      await onEnd?.(e);
    } catch (err) {
      console.error('export end hook failed', err);
    }
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { value, done } = await chunks.next();
        if (done) {
          await end({ outcome: 'complete', bytes });
          controller.close();
        } else {
          const b = enc.encode(value);
          bytes += b.byteLength;
          controller.enqueue(b);
        }
      } catch (e) {
        await end({ outcome: 'failed', bytes, error: e });
        controller.error(e);
      }
    },
    async cancel() {
      await end({ outcome: 'cancelled', bytes });
      await chunks.return(undefined);
    },
  });
}
