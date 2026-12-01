'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useT } from '@/lib/i18n/client';
import { EmptyState, buttonClass } from './ui';

/** What people see when a page throws: no stack trace or message (they can hold internals), only the reference Vercel logs it under. */
export function ErrorView({ error, reset, home }: { error: Error & { digest?: string }; reset: () => void; home: string }) {
  const t = useT();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div role="alert" className="mx-auto w-full max-w-md py-10">
      <EmptyState
        heading
        title={t('Something went wrong')}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={reset} className={buttonClass('primary', 'sm')}>{t('Try again')}</button>
            <Link href={home} className={buttonClass('secondary', 'sm')}>{t('Go to the start page')}</Link>
          </div>
        }
      >
        <p>{t('This page couldn’t load. Nothing you entered was lost unless you were saving. Try again; if it keeps happening, contact us and mention the reference below.')}</p>
        {error.digest && <p className="mt-2 font-mono text-xs">{t('Reference: {v0}', { v0: error.digest })}</p>}
      </EmptyState>
    </div>
  );
}

export function NotFoundView({ home }: { home: string }) {
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-md py-10">
      <EmptyState heading title={t('Page not found')} action={<Link href={home} className={buttonClass('primary', 'sm')}>{t('Go to the start page')}</Link>}>
        <p>{t('This page doesn’t exist, or you don’t have access to it.')}</p>
      </EmptyState>
    </div>
  );
}
