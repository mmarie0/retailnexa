import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { cronSecret, isSupabaseConfigured, supabaseSecretKeyOrNull } from '@/lib/env';
import { sweepEndedSandboxes } from '@/lib/demo/sandbox';

export const runtime = 'nodejs';
export const maxDuration = 300;

function authorized(request: Request) {
  const secret = cronSecret();
  const got = request.headers.get('authorization') ?? '';
  const want = `Bearer ${secret}`;
  return !!secret && got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

/**
 * Daily (Vercel Cron): deletes live-demo sandboxes whose time is up, in case a
 * visitor never came back to end theirs. Every new demo also tidies up to 10,
 * so on busy days most are gone well before this runs.
 */
export async function GET(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!isSupabaseConfigured() || !supabaseSecretKeyOrNull()) return NextResponse.json({ error: 'not configured' }, { status: 503 });
  let total = { deleted: 0, failed: 0 };
  try {
    // Up to 10 rounds of 50, well inside the time limit.
    for (let round = 0; round < 10; round++) {
      const r = await sweepEndedSandboxes(50);
      total = { deleted: total.deleted + r.deleted, failed: total.failed + r.failed };
      if (r.deleted + r.failed < 50 || r.deleted === 0) break;
    }
  } catch (e) {
    console.error('[cron demo-cleanup] failed', e);
    return NextResponse.json({ error: 'job failed', ...total }, { status: 500 });
  }
  if (total.failed > 0) return NextResponse.json(total, { status: 500 });
  return NextResponse.json(total);
}
