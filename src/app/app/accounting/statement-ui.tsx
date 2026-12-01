import { formatMoney } from '@/lib/billing/plans';
import type { Section } from '@/lib/accounting/statements';
import { cx } from '@/components/ui';
import { getLocale, getT } from '@/lib/i18n/server';

/** Section titles are English keys from lib/accounting/statements; account and built-in line names go through t() (English when there's no entry). */
export async function StatementSection({ section, totalLabel }: { section: Section; totalLabel?: string }) {
  const t = await getT(), lang = await getLocale();
  const title = t(section.title);
  return (
    <tbody>
      <tr><th colSpan={2} scope="colgroup" className="px-5 pb-1 pt-4 text-start text-sm font-bold uppercase tracking-wide text-muted rtl:normal-case rtl:tracking-normal">{title}</th></tr>
      {section.lines.length === 0 && <tr><td className="px-5 py-1.5 text-muted" colSpan={2}>{t('Nothing in this period')}</td></tr>}
      {section.lines.map((l) => (
        <tr key={l.id}>
          <td className="break-words px-5 py-1.5">{l.code && <span className="num me-2 text-muted">{l.code}</span>}{t(l.name)}</td>
          <td className="num whitespace-nowrap px-5 text-end">{formatMoney(l.amount)}</td>
        </tr>
      ))}
      <tr className="border-t border-line font-semibold">
        <td className="px-5 py-2">{totalLabel ?? t('Total {v0}', { v0: lang === 'ar' ? title : section.title.toLowerCase() })}</td>
        <td className="num whitespace-nowrap px-5 text-end">{formatMoney(section.total)}</td>
      </tr>
    </tbody>
  );
}

export function TotalRow({ label, cents, strong }: { label: string; cents: number; strong?: boolean }) {
  return (
    <tbody>
      <tr className={cx('border-t-2 border-ink/20', strong ? 'text-lg font-bold' : 'font-bold')}>
        <td className="px-5 py-3">{label}</td>
        <td className={cx('num whitespace-nowrap px-5 text-end', cents < 0 && 'text-late')}>{formatMoney(cents)}</td>
      </tr>
    </tbody>
  );
}
