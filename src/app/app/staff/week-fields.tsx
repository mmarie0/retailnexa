import { type DayShift } from '@/lib/staff/payroll';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, weekdayName } from '@/lib/i18n/config';

/** Seven day rows (Sunday first): a check box to work that day, start, end and lunch minutes. */
export async function WeekFields({ prefix, days, clock }: { prefix: 'reg' | 'wk'; days: (DayShift & { actIn?: string | null; actOut?: string | null } | null)[]; clock?: boolean }) {
  const t = await getT(), loc = dateLocale(await getLocale());
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] text-[14px]">
        <thead className="text-start"><tr><th className="py-1 pe-2">{t('Day')}</th><th className="px-1">{t('Start')}</th><th className="px-1">{t('End')}</th><th className="px-1">{t('Lunch (min)')}</th>{clock && <th className="px-1">{t('Clocked in–out')}</th>}</tr></thead>
        <tbody>
          {Array.from({ length: 7 }, (_, i) => {
            const r = days[i] ?? null, d = weekdayName(loc, i);
            return (
              <tr key={i} className="border-t border-line">
                <td className="py-1.5 pe-2"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" name={`${prefix}-on-${i}`} defaultChecked={!!r} className="size-4 accent-[#3f63de]" />{weekdayName(loc, i, 'short')}</label></td>
                <td className="px-1"><input type="time" name={`${prefix}-in-${i}`} defaultValue={r?.in ?? '09:00'} aria-label={t('{v0} start', { v0: d })} className="w-full rounded-lg bg-soft px-2 py-1" /></td>
                <td className="px-1"><input type="time" name={`${prefix}-out-${i}`} defaultValue={r?.out ?? '17:00'} aria-label={t('{v0} end', { v0: d })} className="w-full rounded-lg bg-soft px-2 py-1" /></td>
                <td className="px-1"><input type="number" min={0} max={240} name={`${prefix}-lunch-${i}`} defaultValue={r?.lunch ?? 30} aria-label={t('{v0} lunch minutes', { v0: d })} className="w-20 rounded-lg bg-soft px-2 py-1" /></td>
                {clock && (
                  <td className="px-1"><span className="flex gap-1">
                    <input type="time" name={`wk-ai-${i}`} defaultValue={r?.actIn ?? ''} aria-label={t('{v0} clocked in', { v0: d })} className="w-full rounded-lg bg-soft px-2 py-1" />
                    <input type="time" name={`wk-ao-${i}`} defaultValue={r?.actOut ?? ''} aria-label={t('{v0} clocked out', { v0: d })} className="w-full rounded-lg bg-soft px-2 py-1" />
                  </span></td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
