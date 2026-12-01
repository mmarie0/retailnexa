/**
 * Zip-bomb guard (#129). The sizes a zip lists in its directory are written by
 * whoever made the file, so they can't be trusted: a patched file can declare
 * 1 KB for a part that inflates to 400 MB. This inflates every entry as a
 * stream, counts the bytes that actually come out, and stops as soon as the
 * total passes the limit. Nothing is kept in memory but the current chunk.
 */
import JSZip from 'jszip';

interface StreamHelper {
  on(event: 'data', cb: (chunk: Uint8Array) => void): StreamHelper;
  on(event: 'end', cb: () => void): StreamHelper;
  on(event: 'error', cb: (e: Error) => void): StreamHelper;
  resume(): StreamHelper;
  pause(): StreamHelper;
}

export type ZipCheck = { ok: true; bytes: number } | { ok: false; reason: 'too-large' | 'unreadable' };

/** Inflates `data` entry by entry and refuses it once more than `limit` bytes come out. */
export async function checkInflatedSize(data: ArrayBuffer | Uint8Array, limit: number): Promise<ZipCheck> {
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(data); } catch { return { ok: false, reason: 'unreadable' }; }
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const result = await new Promise<'ok' | 'too-large' | 'unreadable'>((resolve) => {
      let stream: StreamHelper;
      try {
        stream = (entry as unknown as { internalStream(type: 'uint8array'): StreamHelper }).internalStream('uint8array');
      } catch { resolve('unreadable'); return; }
      let done = false;
      const finish = (r: 'ok' | 'too-large' | 'unreadable') => { if (!done) { done = true; resolve(r); } };
      stream
        .on('data', (chunk) => {
          if (done) return;
          total += chunk.length;
          if (total > limit) { stream.pause(); finish('too-large'); }
        })
        // A size or CRC mismatch (a patched directory) ends here when the entry is under the limit.
        .on('error', () => finish('unreadable'))
        .on('end', () => finish('ok'))
        .resume();
    });
    if (result !== 'ok') return { ok: false, reason: result };
  }
  return { ok: true, bytes: total };
}
