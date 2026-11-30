'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { THEME_COOKIE, themeFrom } from '@/lib/themes';
import { fail, failFrom, ok, type ActionState } from '@/lib/actions';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { LOGO_BUCKET, LOGO_MAX_BYTES, checkLogo, logoPath } from '@/lib/branding/logo';

/** Save the theme on this device (a cookie; nothing about it is stored on the server). */
export async function setTheme(_p: ActionState, form: FormData): Promise<ActionState> {
  const t = themeFrom(String(form.get('theme') ?? ''));
  (await cookies()).set(THEME_COOKIE, t, { path: '/', maxAge: 60 * 60 * 24 * 400, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
  revalidatePath('/app', 'layout');
  return ok('Theme saved on this device.');
}

/** #230: who may change the business logo (same rule as the business profile). */
async function logoGuard() {
  const ctx = await getOrgContext();
  if (!can(ctx, 'org.manage')) return fail('You don’t have permission to do that.');
  if (!ctx.access.canWrite) return fail('Your account is read-only right now, so changes can’t be saved. Check the billing page.');
  return ctx;
}

async function markLogo(orgId: string, at: string | null) {
  const { error, count } = await (await getSupabase()).from('organizations').update({ logo_updated_at: at }, { count: 'exact' }).eq('id', orgId);
  if (error) throw error;
  return !!count;
}

/**
 * #230: upload or replace the business logo. The file's first bytes decide its type (PNG, JPEG or
 * WebP only), it's stored at the fixed path {org}/logo whatever it was called, and Storage RLS
 * checks org.manage again. The org comes from the session, never from the form.
 */
export async function uploadLogo(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await logoGuard();
    if ('ok' in ctx) return ctx;
    const f = form.get('logo');
    if (!(f instanceof Blob) || f.size === 0) return fail('Choose a logo file.');
    if (f.size > LOGO_MAX_BYTES) return fail('The logo can be up to 1 MB.');
    const bytes = new Uint8Array(await f.arrayBuffer());
    const check = checkLogo(bytes);
    if (!check.ok) return fail(check.message);
    const { error } = await (await getSupabase()).storage.from(LOGO_BUCKET)
      .upload(logoPath(ctx.org.id), bytes, { contentType: check.type, upsert: true, cacheControl: '0' });
    if (error) throw error;
    if (!(await markLogo(ctx.org.id, new Date().toISOString()))) return fail('You don’t have permission to do that.');
    revalidatePath('/app', 'layout');
    return ok('Logo saved. Everyone in this business sees it at the top of the page.');
  } catch (e) {
    return failFrom(e);
  }
}

/** #230: remove the business logo; the header goes back to the RetailNexa mark. */
export async function removeLogo(_p: ActionState, _form: FormData): Promise<ActionState> {
  try {
    const ctx = await logoGuard();
    if ('ok' in ctx) return ctx;
    if (!(await markLogo(ctx.org.id, null))) return fail('You don’t have permission to do that.');
    const { error } = await (await getSupabase()).storage.from(LOGO_BUCKET).remove([logoPath(ctx.org.id)]);
    if (error) throw error;
    revalidatePath('/app', 'layout');
    return ok('Logo removed.');
  } catch (e) {
    return failFrom(e);
  }
}
