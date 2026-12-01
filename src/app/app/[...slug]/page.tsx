import { notFound } from 'next/navigation';

/**
 * Any /app/... address that matches no page (QA S2 on #249). Calling notFound()
 * here renders app/not-found.tsx inside the app layout, so a signed-in person
 * keeps the menu and the 404 button leads back to /app, not the marketing site.
 * Static pages always win over this catch-all.
 */
export default function UnknownAppPage(): never {
  notFound();
}
