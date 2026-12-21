import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { ACTIVE_ORG_COOKIE } from '@/lib/auth/context';
import { isSupabaseConfigured } from '@/lib/env';
import { deleteSandbox } from '@/lib/demo/sandbox';
import { DEMO_SESSION_COOKIE, exitUrl, fromOurSite, isSandboxUser } from '@/lib/demo/session';

export const runtime = 'nodejs';

/**
 * Ends this browser's live demo: signs out and deletes the sandbox (business,
 * files and login). Only ever acts on the caller's own demo login; anyone else
 * is just sent on. GET is used by the proxy when the browser session ended
 * (?reason=closed) and by the portal when the time is up (?reason=expired).
 */
async function end(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  if (!fromOurSite(request)) return NextResponse.redirect(new URL('/demo', request.url), { status: 303 });
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user && isSandboxUser(data.user)) {
      await supabase.auth.signOut().catch(() => undefined);
      try {
        await deleteSandbox(data.user.id);
      } catch (e) {
        // The cleanup job deletes it once its time is up.
        console.error('[demo] could not delete a sandbox on exit', e);
      }
    }
  }
  const res = NextResponse.redirect(new URL(exitUrl(q.get('next'), q.get('reason')), request.url), { status: 303 });
  res.cookies.delete(ACTIVE_ORG_COOKIE);
  res.cookies.delete(DEMO_SESSION_COOKIE);
  return res;
}

export const GET = end;
export const POST = end;
