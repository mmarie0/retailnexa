import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { supabasePublicEnv } from '@/lib/env';
import { seedRetail, seedWholesale, supabaseDemoDb } from './seed';
import { DEMO_MINUTES, isSandboxUser, type DemoType } from './session';

/**
 * Live demo sandboxes (see migration 20261203000100). Each visit gets a fresh
 * login that only the server knows the password of, and one business filled
 * with the same made-up records as the staff demos. Everything is deleted when
 * the visit ends. Service-role use here is limited to creating and deleting
 * these throwaway logins and businesses (docs/SECURITY_RULES.md §5); the
 * records themselves are written by the visitor's own session, so every
 * database rule applies to them.
 */

const BUSINESSES: Record<DemoType, { name: string; location: string }> = {
  retail: { name: 'Demo Retail · Bella Beauty Supply', location: 'Main St. store' },
  wholesale: { name: 'Demo Wholesale · Bayline Beauty Distributors', location: 'Warehouse' },
};

const DEMO_TIMEZONE = 'America/New_York';
const storeToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: DEMO_TIMEZONE }).format(new Date());

export interface NewSandbox { userId: string; email: string; password: string }

/** Step 1 (server key): a throwaway demo login. Nothing is in it yet. */
export async function createSandboxLogin(): Promise<NewSandbox> {
  const admin = createAdminClient();
  // .invalid is reserved (RFC 2606): no mail can ever be delivered to it.
  const email = `demo-${randomUUID()}@demo.retailnexa.invalid`;
  const password = randomBytes(24).toString('base64url');
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true,
    app_metadata: { demo_sandbox: true },
    user_metadata: { full_name: 'Demo visitor' },
  });
  if (error || !data.user) throw error ?? new Error('demo login was not created');
  return { userId: data.user.id, email, password };
}

/** A client acting as the signed-in demo login (RLS applies), from its access token. */
export function visitorClient(accessToken: string): SupabaseClient {
  const { url, anonKey } = supabasePublicEnv();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/**
 * Step 2: the sandbox business, filled with made-up records through
 * `visitor` — a Supabase client already signed in as the sandbox login.
 * Returns the business id.
 */
export async function fillSandbox(visitor: SupabaseClient, userId: string, type: DemoType): Promise<string> {
  const admin = createAdminClient();
  const b = BUSINESSES[type];
  const { data: org, error } = await admin.rpc('demo_sandbox_create', {
    p_user: userId, p_business_type: type, p_name: b.name, p_location_name: b.location, p_minutes: DEMO_MINUTES,
  });
  if (error) throw error;
  const orgId = org as string;
  await (type === 'retail' ? seedRetail : seedWholesale)(supabaseDemoDb(visitor), orgId, storeToday());
  const { error: doneErr } = await admin.rpc('demo_sandbox_mark_seeded', { p_org: orgId });
  if (doneErr) throw doneErr;
  return orgId;
}

/**
 * Deletes a demo login's sandbox: its uploaded files, its business (with every
 * record in it) and the login itself. Does nothing to a login that isn't a
 * demo login: the database refuses, and the login's own flag is re-checked
 * before it is deleted.
 */
export async function deleteSandbox(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data: who, error: whoErr } = await admin.auth.admin.getUserById(userId);
  if (whoErr) {
    if (/not found/i.test(whoErr.message)) return false;
    throw whoErr;
  }
  if (!isSandboxUser(who.user)) return false;

  const { data: files, error: filesErr } = await admin.rpc('demo_sandbox_files', { p_user: userId });
  if (filesErr) throw filesErr;
  const byBucket = new Map<string, string[]>();
  for (const f of (files ?? []) as { bucket_id: string; name: string }[]) byBucket.set(f.bucket_id, [...(byBucket.get(f.bucket_id) ?? []), f.name]);
  for (const [bucket, names] of byBucket) {
    for (let i = 0; i < names.length; i += 100) {
      const { error } = await admin.storage.from(bucket).remove(names.slice(i, i + 100));
      // Stop before the business is deleted: once it's gone its files can't be found any more. Cleanup retries.
      if (error) throw new Error(`could not remove demo files from ${bucket}: ${error.message}`);
    }
  }

  const { error: delErr } = await admin.rpc('demo_sandbox_delete', { p_user: userId });
  if (delErr) throw delErr;
  const { error: userErr } = await admin.auth.admin.deleteUser(userId);
  if (userErr && !/not found/i.test(userErr.message)) throw userErr;
  return true;
}

/** Deletes sandboxes whose time is up (or that never finished being made). Returns how many. */
export async function sweepEndedSandboxes(limit = 20): Promise<{ deleted: number; failed: number }> {
  const { data, error } = await createAdminClient().rpc('demo_sandbox_expired', { p_limit: limit });
  if (error) throw error;
  let deleted = 0, failed = 0;
  for (const { user_id } of (data ?? []) as { user_id: string }[]) {
    try {
      if (await deleteSandbox(user_id)) deleted++;
    } catch (e) {
      failed++;
      console.error('[demo] cleanup failed', e);
    }
  }
  return { deleted, failed };
}
