'use server';
import { after } from 'next/server';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { setActiveOrgCookie } from '@/lib/auth/org-cookie';
import { isSupabaseConfigured, supabaseSecretKeyOrNull } from '@/lib/env';
import { fail, failFrom, type ActionState } from '@/lib/actions';
import { clientIpHash, rateLimit } from '@/lib/request';
import { getT } from '@/lib/i18n/server';
import { createSandboxLogin, deleteSandbox, fillSandbox, sweepEndedSandboxes, visitorClient } from '@/lib/demo/sandbox';
import { DEMO_SESSION_COOKIE, isDemoType, isSandboxUser, type DemoType } from '@/lib/demo/session';

/** Starts per network per hour, and for the whole app per hour (each start also uses one Supabase sign-in). */
const PER_IP_PER_HOUR = 6;
const ALL_PER_HOUR = 60;

/**
 * Opens the live demo: ends this browser's current demo (or signs out a real
 * account), makes a fresh sandbox of the chosen kind, signs the browser in to
 * it and goes to the portal. Errors come back as a message; success redirects.
 */
async function begin(type: DemoType): Promise<ActionState | null> {
  const t = await getT();
  if (!isSupabaseConfigured() || !supabaseSecretKeyOrNull()) return fail(t('The live demo isn’t available right now. Please try again later.'));
  if (!(await rateLimit(`demo-start:ip:${await clientIpHash()}`, PER_IP_PER_HOUR, 3600))) {
    return fail(t('You’ve started a lot of demos in the last hour. Please try again a little later.'));
  }
  if (!(await rateLimit('demo-start:all', ALL_PER_HOUR, 3600))) return fail(t('The live demo is busy right now. Please try again in a few minutes.'));

  const supabase = await createClient();
  const { data: current } = await supabase.auth.getUser();
  if (current.user) {
    await supabase.auth.signOut();
    if (isSandboxUser(current.user)) await deleteSandbox(current.user.id).catch((e) => console.error('[demo] could not end the previous demo', e));
  }

  const login = await createSandboxLogin();
  let orgId: string;
  try {
    // One sign-in per demo: the browser's own session, which then fills the sandbox (every database rule applies).
    const { data: signed, error } = await supabase.auth.signInWithPassword({ email: login.email, password: login.password });
    if (error || !signed.session) throw error ?? new Error('demo sign-in returned no session');
    orgId = await fillSandbox(visitorClient(signed.session.access_token), login.userId, type);
  } catch (e) {
    await supabase.auth.signOut().catch(() => undefined);
    await deleteSandbox(login.userId).catch((err) => console.error('[demo] could not remove a half-made demo', err));
    throw e;
  }
  await setActiveOrgCookie(orgId);
  // No maxAge: the browser drops it when it closes, which ends the demo (see src/proxy.ts).
  (await cookies()).set(DEMO_SESSION_COOKIE, '1', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' });
  // Tidy up demos whose time is up, after the visitor has their page.
  after(() => sweepEndedSandboxes(10).catch((e) => console.error('[demo] cleanup failed', e)));
  return null;
}

export async function startDemo(_p: ActionState, form: FormData): Promise<ActionState> {
  const type = form.get('type');
  if (!isDemoType(type)) return fail((await getT())('Choose the retail or the wholesale demo.'));
  try {
    const refused = await begin(type);
    if (refused) return refused;
  } catch (e) {
    console.error('[demo] start failed', e);
    return failFrom(e);
  }
  redirect('/app');
}

/** “Start over” inside the portal: a fresh copy of the same demo. */
export async function restartDemo(form: FormData): Promise<void> {
  const type = form.get('type');
  let refused: ActionState | null = null;
  try {
    refused = await begin(isDemoType(type) ? type : 'retail');
  } catch (e) {
    console.error('[demo] restart failed', e);
    refused = fail('Something went wrong. Please try again.');
  }
  redirect(refused ? '/demo?ended=error' : '/app');
}
