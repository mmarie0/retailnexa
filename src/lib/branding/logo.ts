/**
 * #230 Business logo: which files are accepted. The bucket enforces the same types and size;
 * this check reads the file's first bytes so a renamed file (or an SVG/HTML labelled image/png)
 * is refused before it reaches Storage.
 */
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_BUCKET = 'org-logos';
export type LogoType = 'image/png' | 'image/jpeg' | 'image/webp';
export const LOGO_TYPES: readonly LogoType[] = ['image/png', 'image/jpeg', 'image/webp'];

/** Fixed object path for a business's logo; never built from the uploaded file's name. */
export const logoPath = (orgId: string) => `${orgId}/logo`;

/** The image type from the file signature, or null when it isn't a PNG, JPEG or WebP. */
export function sniffLogoType(b: Uint8Array): LogoType | null {
  const at = (i: number, sig: number[]) => sig.every((v, k) => b[i + k] === v);
  if (b.length >= 8 && at(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (b.length >= 3 && at(0, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  // RIFF....WEBP
  if (b.length >= 12 && at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return 'image/webp';
  return null;
}

export type LogoCheck = { ok: true; type: LogoType } | { ok: false; message: string };

/**
 * Checked in the browser before uploading, so a file that's too big gets this message instead of
 * the request being cut off. The server checks again (checkLogo) whatever the browser did.
 */
export function logoSizeProblem(size: number): string | null {
  return size > LOGO_MAX_BYTES ? 'The logo can be up to 1 MB.' : null;
}

export function checkLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.length === 0) return { ok: false, message: 'Choose a logo file.' };
  if (bytes.length > LOGO_MAX_BYTES) return { ok: false, message: 'The logo can be up to 1 MB.' };
  const type = sniffLogoType(bytes);
  if (!type) return { ok: false, message: 'Use a PNG, JPG or WebP image.' };
  return { ok: true, type };
}

/** Header image URL; the version (the logo's change time) is the browser cache key. */
export function logoSrc(orgId: string, updatedAt: string | null | undefined): string | null {
  if (!updatedAt) return null;
  const v = Date.parse(updatedAt);
  if (!Number.isFinite(v)) return null;
  return `/app/logo?o=${encodeURIComponent(orgId)}&v=${v}`;
}
