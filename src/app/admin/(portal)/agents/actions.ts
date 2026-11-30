'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { adminCan, getAdminContext } from '@/lib/auth/context';
import { getStripe } from '@/lib/billing/stripe';
import { agentCouponId, isStripeConfigured, siteUrl } from '@/lib/env';
import { addAgentCoupon, removeAgentCoupon } from '@/lib/billing/agent-coupon';
import { createAdminClient } from '@/lib/supabase/admin';
import { fail, failFrom, ok, type ActionState } from '@/lib/actions';

/**
 * Take the partner coupon off this account's Stripe subscription (#185). Returns a warning to show
 * when it couldn't, so the admin knows the discount is still there; null when nothing is left to do.
 */
async function dropPartnerCoupon(adminUserId: string, org: string, canRetry: boolean): Promise<string | null> {
  const coupon = agentCouponId();
  // Without Stripe or the coupon configured, no subscription can carry it.
  if (!coupon || !isStripeConfigured()) return null;
  try {
    const stripe = getStripe();
    // Stripe ids aren't readable through the API roles; read them server-side after the admin check.
    const db = createAdminClient();
    await removeAgentCoupon({
      subscriptionFor: async (o) => (await db.from('subscriptions').select('stripe_subscription_id, status').eq('organization_id', o).maybeSingle()).data,
      discounts: async (id) => (await stripe.subscriptions.retrieve(id, { expand: ['discounts'] })).discounts,
      keepDiscounts: async (id, keep, idempotencyKey) => { await stripe.subscriptions.update(id, { discounts: keep.map((d) => ({ discount: d })) }, { idempotencyKey }); },
      audit: async (o, id) => { await db.from('audit_logs').insert({ organization_id: o, actor_user_id: adminUserId, actor_type: 'platform_admin', action: 'sales_agent.discount_removed', target_type: 'subscription', target_id: id }); },
    }, org, coupon);
    return null;
  } catch (e) {
    console.error('[agents] removing partner coupon failed', e);
    return `Saved, but the 50% partner discount is still on that account’s Stripe subscription. ${canRetry ? 'Save again to retry, or remove it in Stripe.' : 'Remove it in Stripe.'}`;
  }
}

const resetTo = () => `${siteUrl()}/auth/confirm?next=/reset-password`;

/**
 * Add a sales agent: creates their login (or uses the existing one for that
 * email), saves the agent record, and emails a link to set their password.
 * Creating the login is the one service-role step (Auth admin API).
 */
export async function addAgent(_p: ActionState, form: FormData): Promise<ActionState> {
  let id: string | null = null;
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'agents')) return fail('Only a superadmin can add sales agents.');
    const f = z.object({
      name: z.string().trim().min(1, 'Enter their name').max(120), email: z.string().trim().toLowerCase().email('Enter their email').max(200),
      phone: z.string().trim().max(40).default(''), ref_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,20}$/, '4 to 20 letters or numbers'),
    }).safeParse(Object.fromEntries(form));
    if (!f.success) return fail('Check the highlighted fields.', Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), i.message])));
    const v = f.data;
    const { data: existing } = await ctx.supabase.from('profiles').select('id').eq('email', v.email).maybeSingle();
    id = existing?.id ?? null;
    if (!id) {
      const { data, error } = await createAdminClient().auth.admin.createUser({ email: v.email, email_confirm: true, user_metadata: { full_name: v.name } });
      if (error || !data.user) return fail(error?.message && /registered|exists/i.test(error.message) ? 'That email already has a login. Try again in a minute.' : 'Couldn’t create the login. Try again.');
      id = data.user.id;
    }
    const { error } = await ctx.supabase.rpc('admin_save_sales_agent', { p_user: id, p_name: v.name, p_phone: v.phone || null, p_ref_code: v.ref_code, p_active: true, p_notes: null });
    if (error) throw error;
    const { error: mailErr } = await ctx.supabase.auth.resetPasswordForEmail(v.email, { redirectTo: resetTo() });
    if (mailErr) console.error('[agents] reset email failed', mailErr.message);
    revalidatePath('/admin/agents');
  } catch (e) { return failFrom(e); }
  redirect(`/admin/agents/${id}?added=1`);
}

export async function updateAgent(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'agents')) return fail('Only a superadmin can change sales agents.');
    const f = z.object({
      id: z.string().uuid(), name: z.string().trim().min(1).max(120), phone: z.string().trim().max(40).default(''),
      ref_code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,20}$/, '4 to 20 letters or numbers'), notes: z.string().max(2000).default(''),
    }).safeParse(Object.fromEntries(form));
    if (!f.success) return fail('Check the highlighted fields.', Object.fromEntries(f.error.issues.map((i) => [String(i.path[0]), i.message])));
    const v = f.data;
    const active = form.getAll('active').includes('true');
    const { data: before } = await ctx.supabase.from('sales_agents').select('discount_org_id').eq('user_id', v.id).maybeSingle();
    const { error } = await ctx.supabase.rpc('admin_save_sales_agent', { p_user: v.id, p_name: v.name, p_phone: v.phone || null, p_ref_code: v.ref_code, p_active: active, p_notes: v.notes || null });
    if (error) throw error;
    revalidatePath(`/admin/agents/${v.id}`);
    // An inactive agent's discount ends: take the coupon off their account's live subscription (#185).
    // Runs on every save while inactive, so saving again retries a failed removal.
    const warning = !active && before?.discount_org_id ? await dropPartnerCoupon(ctx.user.id, before.discount_org_id, true) : null;
    return warning ? fail(warning) : ok('Saved.');
  } catch (e) { return failFrom(e); }
}

export async function sendAgentReset(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'agents')) return fail('Only a superadmin can do that.');
    const id = z.string().uuid().safeParse(form.get('id'));
    if (!id.success) return fail('Agent not found.');
    const { data: a } = await ctx.supabase.from('sales_agents').select('email').eq('user_id', id.data).maybeSingle();
    if (!a) return fail('Agent not found.');
    const { error } = await ctx.supabase.auth.resetPasswordForEmail(a.email, { redirectTo: resetTo() });
    if (error) throw error;
    await createAdminClient().from('audit_logs').insert({ actor_user_id: ctx.user.id, actor_type: 'platform_admin', action: 'sales_agent.password_reset_sent', target_type: 'user', target_id: id.data });
    return ok(`Reset link sent to ${a.email}.`);
  } catch (e) { return failFrom(e); }
}

/** Credit an account to an agent, or clear it. */
export async function assignAgent(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'entitlements')) return fail('Your admin role can’t do that.');
    const f = z.object({ org: z.string().uuid(), agent: z.string().uuid().or(z.literal('')) }).safeParse(Object.fromEntries(form));
    if (!f.success) return fail('Pick an agent.');
    const { error } = await ctx.supabase.rpc('admin_assign_sales_agent', { p_org: f.data.org, p_agent: f.data.agent || null });
    if (error) throw error;
    revalidatePath(`/admin/tenants/${f.data.org}`);
    revalidatePath('/admin/agents', 'layout');
    return ok(f.data.agent ? 'Account credited to the agent.' : 'Agent removed from this account.');
  } catch (e) { return failFrom(e); }
}

export async function setAgentDiscount(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'entitlements')) return fail('Your admin role can’t do that.');
    const f = z.object({ id: z.string().uuid(), org: z.string().uuid().or(z.literal('')) }).safeParse(Object.fromEntries(form));
    if (!f.success) return fail('Pick an account.');
    const { data: before } = await ctx.supabase.from('sales_agents').select('discount_org_id').eq('user_id', f.data.id).maybeSingle();
    const { error } = await ctx.supabase.rpc('admin_set_agent_discount', { p_agent: f.data.id, p_org: f.data.org || null });
    if (error) throw error;
    revalidatePath(`/admin/agents/${f.data.id}`);
    // The old account loses the discount when it's moved or cleared, so one agent never has two (#185).
    const old = before?.discount_org_id as string | null | undefined;
    const warning = old && old !== (f.data.org || null) ? await dropPartnerCoupon(ctx.user.id, old, false) : null;
    if (warning) return fail(warning);
    return ok(f.data.org ? 'Discount account saved. New checkouts for it get 50% off Wholesale.' : 'Discount account cleared.');
  } catch (e) { return failFrom(e); }
}

/**
 * Add the partner coupon to the discount account's existing subscription
 * (for agents who subscribed before they picked it). Explicit admin action only.
 */
export async function applyDiscountToSubscription(_p: ActionState, form: FormData): Promise<ActionState> {
  try {
    const ctx = await getAdminContext();
    if (!adminCan(ctx.role, 'entitlements')) return fail('Your admin role can’t do that.');
    const id = z.string().uuid().safeParse(form.get('id'));
    if (!id.success) return fail('Agent not found.');
    const coupon = agentCouponId();
    if (!coupon) return fail('Set STRIPE_COUPON_AGENT_WHOLESALE first (the 50% coupon in Stripe).');
    const { data: a } = await ctx.supabase.from('sales_agents').select('discount_org_id, is_active').eq('user_id', id.data).maybeSingle();
    if (!a?.discount_org_id || !a.is_active) return fail('This agent has no active discount account.');
    // Stripe ids aren't readable through the API roles; read it server-side after the admin check.
    const { data: sub } = await createAdminClient().from('subscriptions').select('stripe_subscription_id, status, products').eq('organization_id', a.discount_org_id).maybeSingle();
    if (!sub || !['trialing', 'active', 'past_due'].includes(sub.status)) return fail('That account has no live subscription. The discount will apply at checkout.');
    if (!(sub.products as string[]).includes('wholesale')) return fail('That subscription doesn’t include Wholesale.');
    // Keep any other discount the customer has; don't add the coupon twice.
    const stripe = getStripe();
    const result = await addAgentCoupon({
      discounts: async (sid) => (await stripe.subscriptions.retrieve(sid, { expand: ['discounts'] })).discounts,
      setDiscounts: async (sid, items, idempotencyKey) => { await stripe.subscriptions.update(sid, { discounts: items }, { idempotencyKey }); },
    }, sub.stripe_subscription_id, coupon);
    if (result === 'already_on_subscription') return ok('The partner discount is already on this subscription. Nothing changed.');
    await createAdminClient().from('audit_logs').insert({ organization_id: a.discount_org_id, actor_user_id: ctx.user.id, actor_type: 'platform_admin', action: 'sales_agent.discount_applied', target_type: 'subscription', target_id: sub.stripe_subscription_id });
    return ok('Partner discount added to the subscription in Stripe. It applies from the next invoice.');
  } catch (e) { return failFrom(e); }
}
