import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { supabasePublishableKey, supabaseUrl } from '@/lib/env-public';
import { REF_COOKIE } from '@/lib/referral';
import { DEMO_SESSION_COOKIE, isSandboxUser } from '@/lib/demo/session';

/**
 * Refreshes the Supabase session cookie on every matched request and performs
 * an *optimistic* redirect for signed-out visitors. Real authorization happens
 * in the data access layer (src/lib/auth/context.ts) and in Postgres RLS.
 */
const PROTECTED = ['/app', '/admin', '/onboarding', '/account', '/partner'];

/** Remember a sales agent's referral code (?ref=CODE) for 60 days, so the new business is credited at signup. */
function keepReferral(request: NextRequest, response: NextResponse) {
  const ref = request.nextUrl.searchParams.get('ref')?.trim().toUpperCase();
  if (ref && /^[A-Z0-9]{4,20}$/.test(ref)) response.cookies.set(REF_COOKIE, ref, { maxAge: 60 * 86_400, path: '/', sameSite: 'lax', httpOnly: true, secure: request.nextUrl.protocol === 'https:' });
  return response;
}

export async function proxy(request: NextRequest) {
  const url = supabaseUrl();
  const key = supabasePublishableKey();
  const isProtected = PROTECTED.some((p) => request.nextUrl.pathname === p || request.nextUrl.pathname.startsWith(`${p}/`));

  if (!url || !key) {
    if (isProtected) return NextResponse.redirect(new URL('/login?error=not_configured', request.url));
    return keepReferral(request, NextResponse.next());
  }

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (toSet) => {
        for (const { name, value } of toSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of toSet) response.cookies.set(name, value, options);
      },
    },
  });

  // Do not run code between createServerClient and getUser (session refresh relies on it).
  const { data } = await supabase.auth.getUser();

  if (isProtected && !data.user) {
    const login = new URL('/login', request.url);
    login.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(login);
  }
  // Live demo logins: the demo resets every browser session, and account pages are off.
  if (isProtected && isSandboxUser(data.user)) {
    const path = request.nextUrl.pathname;
    // Carry any refreshed session cookies, so /demo/exit can still tell whose demo to end.
    const go = (to: string) => {
      const r = NextResponse.redirect(new URL(to, request.url));
      for (const c of response.cookies.getAll()) r.cookies.set(c);
      return r;
    };
    if (!request.cookies.get(DEMO_SESSION_COOKIE)) return go('/demo/exit?reason=closed');
    if (path !== '/app' && !path.startsWith('/app/')) return go('/app');
  }
  return keepReferral(request, response);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/webhooks|api/cron|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml)$).*)'],
};
