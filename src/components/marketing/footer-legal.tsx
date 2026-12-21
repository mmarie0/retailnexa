'use client';
import { usePathname } from 'next/navigation';
import { useT } from '@/lib/i18n/client';

/** Copyright on every marketing page. The operating company is named only on the landing page, in small type. */
export function FooterLegal() {
  const t = useT();
  const year = new Date().getFullYear();
  if (usePathname() === '/') {
    return (
      <p className="mx-auto max-w-6xl px-4 pb-8 text-xs text-muted">
        {t('© {v0} Rivascale · Operated by Axis Merchant Services LLC', { v0: year })}
      </p>
    );
  }
  return <p className="mx-auto max-w-6xl px-4 pb-8 text-sm text-muted">{t('© {v0} Rivascale', { v0: year })}</p>;
}
