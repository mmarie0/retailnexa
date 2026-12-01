'use server';
import { getOrgContext, getSupabase } from '@/lib/auth/context';
import { failFrom, ok, type ActionState } from '@/lib/actions';
import { cleanOrder } from './nav';

/**
 * #231: save this person's side menu order for the current business. An empty
 * list resets it to the default order. The business and the person come from
 * the session, never from the request; the order only changes where sections
 * sit, never which ones show.
 */
export async function saveNavOrder(order: string[]): Promise<ActionState> {
  try {
    const ctx = await getOrgContext();
    const keys = cleanOrder(order);
    const sb = await getSupabase();
    if (keys.length === 0) {
      const { error } = await sb.from('nav_preferences').delete().eq('user_id', ctx.user.id).eq('organization_id', ctx.org.id);
      if (error) return failFrom(error);
      return ok('Menu order reset.');
    }
    const { error } = await sb.from('nav_preferences')
      .upsert({ user_id: ctx.user.id, organization_id: ctx.org.id, area_order: keys }, { onConflict: 'user_id,organization_id' });
    if (error) return failFrom(error);
    return ok('Menu order saved.');
  } catch (e) {
    return failFrom(e);
  }
}

