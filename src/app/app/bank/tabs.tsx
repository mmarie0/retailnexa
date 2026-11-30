import Link from 'next/link';
import { cx } from '@/components/ui';
import { getT } from '@/lib/i18n/server';

export const TABS = [
  { href: '/app/bank', label: 'Statement' },
  { href: '/app/bank/checks', label: 'Check register' },
  { href: '/app/bank/card-deposits', label: 'Card deposits' },
];

/** Bank sections (#109). One row that scrolls on narrow phones instead of wrapping a label inside its pill (QA Low on #234). */
export async function BankTabs({ active }: { active: string }) {
  const tr = await getT();
  return (
    <nav aria-label={tr('Bank')} className="flex max-w-full gap-1 self-start overflow-x-auto rounded-full bg-soft p-1">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active === t.href ? 'page' : undefined}
          className={cx('shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold', active === t.href ? 'bg-card text-ink shadow-[var(--shadow-card)]' : 'text-muted hover:text-ink')}>{tr(t.label)}</Link>
      ))}
    </nav>
  );
}
