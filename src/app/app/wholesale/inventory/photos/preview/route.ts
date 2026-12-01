import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { PhotoFetchError, fetchPhoto } from '@/lib/wholesale/upc-lookup';
import { PHOTO_FETCHES_PER_10_MIN } from '@/lib/wholesale/lookup-pace';
import { rateLimit } from '@/lib/request';

/**
 * Shows one suggested photo (?item=<id>&i=<0-5>) through our server, so the
 * page keeps its strict image policy and the viewer's browser never contacts
 * the other site. Only links the lookup stored for that item, with the same
 * checks as approving (public https host, image type, 3 MB).
 */
export async function GET(req: Request) {
  const ctx = await getOrgContext();
  if (ctx.org.businessType === 'retail' || !can(ctx, 'wholesale.catalog.manage')) return new Response('Not allowed', { status: 403 });
  const sp = new URL(req.url).searchParams;
  const item = sp.get('item') ?? '', i = Number(sp.get('i'));
  if (!/^[0-9a-f-]{36}$/.test(item) || !Number.isInteger(i) || i < 0 || i > 5) return new Response('Bad request', { status: 400 });
  const { data } = await (await getSupabase()).from('items').select('image_suggestions').eq('organization_id', ctx.org.id).eq('id', item).maybeSingle();
  const url = (data?.image_suggestions as string[] | null)?.[i];
  if (!url) return new Response('Not found', { status: 404 });
  if (!(await rateLimit(`ws-photo-fetch:org:${ctx.org.id}`, PHOTO_FETCHES_PER_10_MIN, 600))) {
    return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '120' } });
  }
  try {
    const p = await fetchPhoto(url);
    return new Response(new Uint8Array(p.bytes), { headers: {
      'Content-Type': p.type, 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } });
  } catch (e) {
    if (e instanceof PhotoFetchError) return new Response('Unavailable', { status: 502 });
    throw e;
  }
}
