import type { Metadata } from 'next';
import Link from 'next/link';
import { can, getOrgContext } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { PrintButton } from '@/components/print-button';
import { SubmitButton } from '@/components/submit-button';
import { Card, EmptyState, Notice, cx } from '@/components/ui';
import { formatMoney } from '@/lib/billing/plans';
import { activeOn, addDays, dayHours, dayPlan, t12, weekStart } from '@/lib/staff/payroll';
import { Stat } from '../../_dashboard/tiles';
import { ReadOnlyNotice } from '../../read-only-notice';
import { loadStaff } from '../_data';
import { copyWeek, saveWeek } from '../actions';
import { WeekFields } from '../week-fields';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn, weekdayName } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Schedule' };
const labelIn = (loc: string) => (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString(loc, { timeZone: 'UTC', ...o });

/** #102 Weekly schedule: who works when, copy last week, print, schedule cost. */
export default async function SchedulePage({ searchParams }: PageProps<'/app/staff/schedule'>) {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), loc = dateLocale(lang), label = labelIn(loc);
  if (!can(ctx, 'schedule.view')) return <Notice tone="warning">{t('You don’t have access to the schedule.')}</Notice>;
  const sp = await searchParams;
  const pick = (d: string) => weekStart(typeof sp.w === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(sp.w) ? sp.w : d, 0);
  const s = await loadStaff(ctx, (d) => ({ from: pick(d), to: addDays(pick(d), 6) }));
  const wk = pick(s.today);
  const days = Array.from({ length: 7 }, (_, i) => addDays(wk, i));
  const emps = s.employees.filter((e) => days.some((d) => activeOn(e, d)));
  const editable = can(ctx, 'schedule.manage') && ctx.access.canWrite;
  const hoursOf = (eId: string) => days.reduce((a, d) => a + dayHours(s.employees.find((e) => e.id === eId)!, s.pays.get(eId), d, s.idx, s.rules), 0);
  const costOf = (eId: string) => {
    const p = s.pays.get(eId);
    if (!p) return 0;
    const e = s.employees.find((x) => x.id === eId)!;
    if (p.pay_type === 'salary') return Math.round((p.rate_cents / 365) * days.filter((d) => activeOn(e, d)).length * (1 + p.burden_pct / 100));
    return Math.round(hoursOf(eId) * p.rate_cents * (1 + p.burden_pct / 100));
  };
  const totalHours = emps.reduce((a, e) => a + hoursOf(e.id), 0);
  const totalCost = emps.reduce((a, e) => a + costOf(e.id), 0);
  const perDay = days.map((d) => emps.filter((e) => dayPlan(e, d, s.idx) && activeOn(e, d)).length);

  return (
    <>
      <ReadOnlyNotice show={can(ctx, 'schedule.manage') && !ctx.access.canWrite} />
      <nav aria-label={t('Week')} className="flex items-center justify-between gap-2">
        <Link href={`/app/staff/schedule?w=${addDays(wk, -7)}`} aria-label={t('Previous week')} className="no-print grid size-10 place-items-center rounded-full bg-card text-lg shadow-[var(--shadow-card)]"><span className="rtl:-scale-x-100">‹</span></Link>
        <div className="text-center">
          <h1 className="text-[22px] font-bold tracking-tight">{label(wk, { month: 'short', day: 'numeric' })} – {label(addDays(wk, 6), { month: 'short', day: 'numeric', year: 'numeric' })}</h1>
          {wk !== weekStart(s.today, 0) && <Link href="/app/staff/schedule" className="no-print text-sm font-semibold text-accent-strong">{t('This week')}</Link>}
        </div>
        <Link href={`/app/staff/schedule?w=${addDays(wk, 7)}`} aria-label={t('Next week')} className="no-print grid size-10 place-items-center rounded-full bg-card text-lg shadow-[var(--shadow-card)]"><span className="rtl:-scale-x-100">›</span></Link>
      </nav>
      <div className="grid grid-cols-2 gap-2.5">
        <Stat block="blue" label={t('Scheduled hours')} value={totalHours.toFixed(1)} sub={tn(t, lang, emps.length, '1 person', '{n} people')} />
        {s.seePay ? <Stat block="indigo" label={t('Schedule cost')} value={formatMoney(totalCost)} sub={t('Incl. employer taxes')} /> : <Stat label={t('Busiest day')} value={perDay.some(Boolean) ? weekdayName(loc, perDay.indexOf(Math.max(...perDay))) : '—'} />}
      </div>
      <div className="no-print flex flex-wrap gap-2">
        {editable && <ActionForm action={copyWeek} className="flex flex-col gap-1"><input type="hidden" name="week" value={wk} /><SubmitButton size="sm" variant="secondary" pendingText={t('Copying…')}>{t('Copy last week')}</SubmitButton></ActionForm>}
        <PrintButton label={t('Print this week')} />
      </div>
      {emps.length === 0 ? (
        <EmptyState title={t('No one to schedule yet')}>{can(ctx, 'employees.manage') ? <>{t('Add employees on the Employees page.')} <Link href="/app/staff" className="font-semibold text-accent-strong">{t('Go to Employees')}</Link></> : null}</EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-[14px]">
            <thead className="text-start"><tr><th className="px-4 py-3">{t('Employee')}</th>{days.map((d) => <th key={d} className={cx('px-2 py-3', d === s.today && 'text-accent-strong')}>{label(d, { weekday: 'short', day: 'numeric' })}</th>)}<th className="px-4 text-end">{t('Hours')}</th></tr></thead>
            <tbody>
              {emps.map((e) => (
                <tr key={e.id} className="border-t border-line align-top">
                  <td className="px-4 py-2.5 font-semibold">{e.name}{e.role_title && <span className="block text-xs font-normal text-muted">{e.role_title}</span>}</td>
                  {days.map((d) => {
                    const p = activeOn(e, d) ? dayPlan(e, d, s.idx) : null;
                    const weekOff = s.idx.get(`${e.id}|${d}`)?.off;
                    return (
                      <td key={d} className={cx('px-2 py-2.5', p?.fromWeek && 'font-semibold text-accent-strong')}>
                        {p ? <>{t12(p.in, lang)}–{t12(p.out, lang)}{p.actIn && p.actOut && <span className="block text-xs text-muted">{t('in {v0}', { v0: `${t12(p.actIn, lang)}–${t12(p.actOut, lang)}` })}</span>}</> : <span className="text-muted">{weekOff ? t('Off') : '—'}</span>}
                      </td>
                    );
                  })}
                  <td className="num px-4 py-2.5 text-end">{hoursOf(e.id).toFixed(1)}{s.seePay && <span className="block text-xs text-muted">{formatMoney(costOf(e.id))}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="no-print px-4 pb-3 text-xs text-muted">{t('Blue times are changed for this week only; the rest follow each person’s regular schedule.')}</p>
        </Card>
      )}
      {editable && emps.length > 0 && (
        <section className="no-print flex flex-col gap-2">
          <h2 className="text-lg font-bold">{t('Change this week')}</h2>
          <ul className="flex flex-col gap-2">
            {emps.map((e) => (
              <li key={e.id}>
                <Card className="py-3">
                  <details>
                    <summary className="cursor-pointer font-semibold">{e.name}</summary>
                    <ActionForm action={saveWeek} className="mt-3 flex flex-col gap-3">
                      <input type="hidden" name="employee_id" value={e.id} />
                      <input type="hidden" name="week" value={wk} />
                      <WeekFields prefix="wk" clock days={days.map((d) => { const p = dayPlan(e, d, s.idx); return p ? { in: p.in, out: p.out, lunch: p.lunch ?? 0, actIn: p.actIn, actOut: p.actOut } : null; })} />
                      <div className="flex flex-wrap gap-2">
                        <SubmitButton size="sm" pendingText={t('Saving…')}>{t('Save this week')}</SubmitButton>
                        <SubmitButton size="sm" variant="ghost" name="reset" value="true" pendingText={t('Resetting…')}>{t('Back to regular schedule')}</SubmitButton>
                      </div>
                    </ActionForm>
                  </details>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
