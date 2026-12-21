import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { ACTIVE_ORG_COOKIE } from '@/lib/auth/context';
import { DEMO_SESSION_COOKIE, isSandboxUser } from '@/lib/demo/session';

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  // Signing out of the live demo ends it (its sandbox is deleted there).
  const { data } = await supabase.auth.getUser();
  if (data.user && isSandboxUser(data.user)) return NextResponse.redirect(new URL('/demo/exit', request.url), { status: 307 });
  await supabase.auth.signOut();
  const res = NextResponse.redirect(new URL('/', request.url), { status: 303 });
  res.cookies.delete(ACTIVE_ORG_COOKIE);
  res.cookies.delete(DEMO_SESSION_COOKIE);
  return res;
}
