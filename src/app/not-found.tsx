import type { Metadata } from 'next';
import { NotFoundView } from '@/components/error-view';
import { Logo } from '@/components/ui';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Page not found', robots: { index: false } };

export default function NotFound() {
  return (
    <main id="main" className="flex min-h-dvh flex-col items-center px-4 py-10">
      <Link href="/" className="mb-4"><Logo /></Link>
      <NotFoundView home="/" />
    </main>
  );
}
