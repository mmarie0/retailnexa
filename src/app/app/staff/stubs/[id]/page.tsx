import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { PrintButton } from '@/components/print-button';
import { Card, Notice, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { PAY_METHOD_LABEL } from '@/lib/staff/payroll';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Paystubs' };
const dateIn = (loc: string) => (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(loc, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
type L = { id: string; employee_id: string; pay_type: string; hours: number; overtime_hours: number; rate_cents: number; regular_cents: number; overtime_cents: number;
  bonus_cents: number; gross_cents: number; advance_cents: number; net_cents: number; employer_tax_cents: number; pay_method: 'cash' | 'check' | 'ach' | null };

/** Printable paystubs for one pay run (save as PDF from the print dialog). */
export default async function RunStubsPage({ params, searchParams }: PageProps<'/app/staff/stubs/[id]'>) {
  const ctx = await getOrgContext();
  const t = await getT(), dl = dateIn(dateLocale(await getLocale()));
  if (!can(ctx, 'payroll.view')) return <Notice tone="warning">{t('You don’t have access to payroll.')}</Notice>;
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const method = sp.method === 'cash' || sp.method === 'check' || sp.method === 'ach' ? sp.method : 'all';
  const withTax = sp.tax === '1';
  const supabase = await getSupabase();
  const [{ data: run }, { data: lines }, { data: emps }, { data: org }] = await Promise.all([
    supabase.from('pay_runs').select('id, pay_date, period_start, period_end, voided_at').eq('id', id).eq('organization_id', ctx.org.id).maybeSingle(),
    supabase.from('pay_run_lines').select('id, employee_id, pay_type, hours, overtime_hours, rate_cents, regular_cents, overtime_cents, bonus_cents, gross_cents, advance_cents, net_cents, employer_tax_cents, pay_method')
      .eq('run_id', id).eq('organization_id', ctx.org.id),
    supabase.from('employees').select('id, name, role_title').eq('organization_id', ctx.org.id),
    supabase.from('organizations').select('name, legal_name').eq('id', ctx.org.id).maybeSingle(),
  ]);
  if (!run) notFound();
  const who = new Map((emps ?? []).map((e) => [e.id, e]));
  const all = (lines ?? []) as L[];
  const shown = all.filter((l) => method === 'all' || l.pay_method === method).sort((a, b) => (who.get(a.employee_id)?.name ?? '').localeCompare(who.get(b.employee_id)?.name ?? ''));
  const q = (o: { method?: string; tax?: boolean }) => {
    const p = new URLSearchParams(); const m = o.method ?? method, tx = o.tax ?? withTax;
    if (m !== 'all') p.set('method', m); if (tx) p.set('tax', '1');
    const s = p.toString(); return s ? `?${s}` : '';
  };
  const n = (v: unknown) => Number(v ?? 0);
  const business = (org?.legal_name as string | null) || (org?.name as string | undefined) || ctx.org.name;

  return (
    <>
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <Link href="/app/staff/stubs" className="font-semibold text-accent-strong"><span className="rtl-flip inline-block">‹</span> {t('All pay runs')}</Link>
        <PrintButton label={t('Print / save as PDF')} />
      </div>
      <nav aria-label={t('Filter')} className="no-print flex flex-wrap gap-1.5">
        {(['all', 'cash', 'check', 'ach'] as const).map((m) => (
          <Link key={m} href={`/app/staff/stubs/${id}${q({ method: m })}`} aria-current={method === m ? 'page' : undefined}
            className={cx('rounded-full px-3 py-1.5 text-sm font-semibold', method === m ? 'bg-accent text-on-accent' : 'bg-card text-muted shadow-[var(--shadow-card)]')}>
            {m === 'all' ? `${t('All')} (${all.length})` : `${t(PAY_METHOD_LABEL[m])} (${all.filter((l) => l.pay_method === m).length})`}
          </Link>
        ))}
        <Link href={`/app/staff/stubs/${id}${q({ tax: !withTax })}`} className="rounded-full bg-card px-3 py-1.5 text-sm font-semibold text-accent-strong shadow-[var(--shadow-card)]">
          {t(withTax ? 'Hide employer taxes' : 'Show employer taxes')}
        </Link>
      </nav>
      {run.voided_at && <Notice tone="warning">{t('This pay run was voided.')}</Notice>}
      {shown.length === 0 ? <p className="rounded-[14px] bg-card p-4 text-center text-sm text-muted">{t('No paystubs for this filter.')}</p> : shown.map((l, i) => {
        const e = who.get(l.employee_id);
        const rows: [string, number, string?][] = [
          [l.pay_type === 'salary' ? t('Salary') : t('Regular {v0} hrs × {v1}', { v0: n(l.hours) - n(l.overtime_hours), v1: formatMoney(n(l.rate_cents)) }), n(l.regular_cents)],
          ...(n(l.overtime_cents) ? [[t('Overtime {v0} hrs', { v0: n(l.overtime_hours) }), n(l.overtime_cents)] as [string, number]] : []),
          ...(n(l.bonus_cents) ? [[t('Bonus'), n(l.bonus_cents)] as [string, number]] : []),
        ];
        return (
          <Card key={l.id} className={cx('flex flex-col gap-3 print:shadow-none', i < shown.length - 1 && 'print-break')}>
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-line pb-3">
              <div><p className="text-lg font-bold" dir="auto">{business}</p><p className="text-sm text-muted">{t('Paystub')}</p></div>
              <div className="text-end text-sm"><p className="font-semibold">{t('Pay date {v0}', { v0: dl(run.pay_date) })}</p><p className="text-muted">{t('Period {v0} – {v1}', { v0: dl(run.period_start), v1: dl(run.period_end) })}</p></div>
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-[15px]">
              <p><span className="font-semibold">{e?.name ?? t('Employee')}</span>{e?.role_title && <span className="text-muted"> · {e.role_title}</span>}</p>
              <p className="text-muted">{t('Paid by {v0}', { v0: l.pay_method ? t(PAY_METHOD_LABEL[l.pay_method]) : '—' })}</p>
            </div>
            <table className="w-full text-[15px]">
              <tbody>
                {rows.map(([label, c]) => <tr key={label}><td className="py-1">{label}</td><td className="num py-1 text-end">{formatMoney(c)}</td></tr>)}
                <tr className="border-t border-line font-semibold"><td className="py-1">{t('Gross pay')}</td><td className="num py-1 text-end">{formatMoney(n(l.gross_cents))}</td></tr>
                {n(l.advance_cents) > 0 && <tr><td className="py-1">{t('Advance taken back')}</td><td className="num py-1 text-end">−{formatMoney(n(l.advance_cents))}</td></tr>}
                <tr className="border-t border-line text-lg font-bold"><td className="py-1.5">{t('Net pay')}</td><td className="num py-1.5 text-end">{formatMoney(n(l.net_cents))}</td></tr>
                {withTax && <tr className="text-sm text-muted"><td className="py-1">{t('Employer taxes & benefits (paid by the business)')}</td><td className="num py-1 text-end">{formatMoney(n(l.employer_tax_cents))}</td></tr>}
              </tbody>
            </table>
            <p className="text-xs text-muted">{t('No taxes were withheld from this pay. Keep this for your records.')}</p>
          </Card>
        );
      })}
    </>
  );
}
