/**
 * Live demo sandboxes: shared names that the proxy (edge), the app and the
 * server code all use. No server-only imports here.
 */

/** How long one demo visit can last before its sandbox ends (minutes). */
export const DEMO_MINUTES = 120;

/**
 * Browser-session cookie (no expiry) set when a demo starts. A demo login that
 * arrives without it has closed the browser since, so its sandbox is ended:
 * the demo resets every session.
 */
export const DEMO_SESSION_COOKIE = 'rn_demo';

export const DEMO_TYPES = ['retail', 'wholesale'] as const;
export type DemoType = (typeof DEMO_TYPES)[number];
export const isDemoType = (v: unknown): v is DemoType => typeof v === 'string' && (DEMO_TYPES as readonly string[]).includes(v);

/** A live-demo login. The flag is in app metadata, which only the server (service role) can set. */
export function isSandboxUser(user: { app_metadata?: Record<string, unknown> | null } | null | undefined): boolean {
  return user?.app_metadata?.demo_sandbox === true;
}

/** Where /demo/exit may send a visitor after ending their demo (never a free-form URL). */
export const EXIT_TARGETS = { demo: '/demo', signup: '/signup', home: '/' } as const;
export type ExitTarget = keyof typeof EXIT_TARGETS;
export function exitUrl(next: string | null | undefined, reason: string | null | undefined): string {
  const target = next && Object.hasOwn(EXIT_TARGETS, next) ? EXIT_TARGETS[next as ExitTarget] : EXIT_TARGETS.demo;
  if (target !== '/demo') return target;
  const why = reason === 'expired' || reason === 'closed' ? reason : 'left';
  return `/demo?ended=${why}`;
}

/**
 * Only our own pages (and the browser itself: typed address, bookmark) may end a demo; another site
 * linking to /demo/exit just lands on /demo. Browsers without Sec-Fetch-Site are allowed (SameSite=Lax
 * already keeps the session cookie off cross-site POSTs).
 */
export function fromOurSite(request: { headers: { get(name: string): string | null } }): boolean {
  const site = request.headers.get('sec-fetch-site');
  return site === null || site === 'same-origin' || site === 'none';
}
