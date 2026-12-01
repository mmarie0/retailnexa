import { getOrgContext, getSupabase } from '@/lib/auth/context';
import { LOGO_BUCKET, logoPath, sniffLogoType } from '@/lib/branding/logo';

const MISSING = { status: 404, headers: { 'Cache-Control': 'private, no-store' } };

/**
 * #230: the current business's logo, for the header <img>. The business comes from the session
 * (getOrgContext); the ?o= value is only part of the cache key and must match it. Storage RLS lets
 * only that business's members read the file. Served with its sniffed image type and nosniff, so
 * it can only ever render as an image.
 */
export async function GET(req: Request) {
  const ctx = await getOrgContext();
  if (new URL(req.url).searchParams.get('o') !== ctx.org.id) return new Response(null, MISSING);
  const { data, error } = await (await getSupabase()).storage.from(LOGO_BUCKET).download(logoPath(ctx.org.id));
  if (error || !data) return new Response(null, MISSING);
  const bytes = new Uint8Array(await data.arrayBuffer());
  const type = sniffLogoType(bytes);
  if (!type) return new Response(null, MISSING);
  return new Response(bytes, {
    headers: {
      'Content-Type': type,
      // The URL carries the logo's change time, so a cached copy is never stale.
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}
