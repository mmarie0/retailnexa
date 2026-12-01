import type { Metadata } from 'next';
import { NotFoundView } from '@/components/error-view';
import { Logo } from '@/components/ui';
import { ErrorLocaleRoot } from '@/lib/i18n/error-locale-root';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

/** The root 404 sits outside every section layout; ErrorLocaleRoot reads the language in the browser so this page stays static (#190). */
export default function NotFound() {
  return (
    <ErrorLocaleRoot>
      <main id="main" className="flex min-h-dvh flex-col items-center px-4 py-10">
        <Link href="/" className="mb-4"><Logo /></Link>
        <NotFoundView home="/" />
      </main>
    </ErrorLocaleRoot>
  );
}
