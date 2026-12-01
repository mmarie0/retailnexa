import type { Metadata } from 'next';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Badge, Card, Eyebrow, Field, Input, Notice, PageHeader, Select, Textarea } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { formatMoney } from '@/lib/billing/plans';
import { todayIn } from '@/lib/time';
import { pageAll } from '@/lib/page-all';
import { TEMPLATES, everyText, schedule, spent, type Due, type LogRow, type Task } from '@/lib/upkeep';
import { fmtDate } from '../bills/format';
import { ReadOnlyNotice } from '../read-only-notice';
import { Stat } from '../_dashboard/tiles';
import { markDone, removeUpkeepItem, saveTask } from './actions';
import { getLocale, getT } from '@/lib/i18n/server';
import { dateLocale, tn, type Locale, type T } from '@/lib/i18n/config';

export const metadata: Metadata = { title: 'Upkeep' };
export const PILL = { late: ['danger', 'Overdue'], soon: ['warning', 'Due soon'], ok: ['good', 'On track'] } as const;
const dueText = (t: Due, tr: T, lang: Locale) => (t.days < 0 ? tn(tr, lang, -t.days, '{n} day overdue', '{n} days overdue') : t.days === 0 ? tr('Due today')
  : tr('Due {v0} · in {v1}', { v0: fmtDate(t.due, dateLocale(lang)), v1: tn(tr, lang, t.days, '{n} day', '{n} days') }));
export const UNITS = { days: 'days', weeks: 'weeks', months: 'months', years: 'years' } as const;

function TaskFields({ t, tr, stores, today }: { t?: Due; tr: T; stores: { id: string; name: string }[]; today: string }) {
  const p = t?.id ?? 'new';
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="id" value={t?.id ?? ''} />
      <Field label={tr('Task')} htmlFor={`${p}-name`}><Input id={`${p}-name`} name="name" defaultValue={t?.name} required maxLength={80} placeholder={tr('HVAC filter change')} /></Field>
      <Field label={tr('Every')} htmlFor={`${p}-n`}>
        <span className="flex gap-2">
          <Input id={`${p}-n`} name="every_n" type="number" min={1} max={120} defaultValue={t?.every_n ?? 1} className="w-20" required />
          <Select name="every_unit" defaultValue={t?.every_unit ?? 'months'} aria-label={tr('Days, weeks, months or years')}>{Object.entries(UNITS).map(([u, l]) => <option key={u} value={u}>{tr(l)}</option>)}</Select>
        </span>
      </Field>
      <Field label={tr('Last done (optional)')} htmlFor={`${p}-last`}><Input id={`${p}-last`} name="last_done" type="date" max={today} defaultValue={t?.last_done ?? ''} /></Field>
      <Field label={tr('Area (optional)')} htmlFor={`${p}-area`}><Input id={`${p}-area`} name="area" defaultValue={t?.area ?? ''} maxLength={40} placeholder={tr('HVAC')} /></Field>
      <Field label={tr('Who does it (optional)')} htmlFor={`${p}-vendor`}><Input id={`${p}-vendor`} name="vendor" defaultValue={t?.vendor ?? ''} maxLength={80} /></Field>
      {stores.length > 1 ? (
        <Field label={tr('Store')} htmlFor={`${p}-loc`}><Select id={`${p}-loc`} name="location_id" defaultValue={t?.location_id ?? ''}><option value="">{tr('Every store')}</option>{stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
      ) : <input type="hidden" name="location_id" value="" />}
      <div className="sm:col-span-3"><Field label={tr('Notes (optional)')} htmlFor={`${p}-notes`}><Textarea id={`${p}-notes`} name="notes" rows={2} defaultValue={t?.notes ?? ''} maxLength={500} /></Field></div>
      {t && (
        <label className="flex items-center gap-2 text-[15px]"><input type="hidden" name="active" value="false" /><input type="checkbox" name="active" value="true" defaultChecked={t.is_active} className="size-4 accent-[#3f63de]" />{tr('Active (untick to pause)')}</label>
      )}
    </div>
  );
}

/** #115 Upkeep: recurring maintenance with what's overdue and coming up, a log with costs, and suggested tasks. */
export default async function UpkeepPage() {
  const ctx = await getOrgContext();
  const t = await getT(), lang = await getLocale(), dl = dateLocale(lang);
  if (!(['maintenance.view', 'tasks.view'] as const).some((p) => can(ctx, p))) return <Notice tone="warning">{t('You don’t have access to maintenance.')}</Notice>;
  const sb = await getSupabase();
  const [{ data: tz }, tasks, log, { data: locs }] = await Promise.all([
    sb.from('organizations').select('timezone').eq('id', ctx.org.id).maybeSingle(),
    pageAll<Task>((a, b) => sb.from('maintenance_tasks').select('id, name, area, every_n, every_unit, last_done, vendor, notes, is_active, location_id, created_at').eq('organization_id', ctx.org.id).order('id').range(a, b)),
    pageAll<LogRow>((a, b) => sb.from('maintenance_log').select('id, task_id, done_on, cost_cents, note').eq('organization_id', ctx.org.id).order('id').range(a, b)),
    sb.rpc('my_locations', { p_org: ctx.org.id }),
  ]);
  const today = todayIn(tz?.timezone);
  const stores = (locs ?? []) as { id: string; name: string }[];
  const { active, paused } = schedule(tasks, log, today);
  const cost = spent(log, today);
  const manage = can(ctx, 'tasks.manage') && ctx.access.canWrite, complete = can(ctx, 'maintenance.complete') && ctx.access.canWrite;
  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  const have = new Set(tasks.map((x) => x.name.toLowerCase()));
  // A suggestion added in Arabic is saved under its Arabic name, so check both names.
  const suggestions = TEMPLATES.map((x, i) => ({ ...x, i })).filter((x) => !have.has(x.name.toLowerCase()) && !have.has(t(x.name).toLowerCase()));

  const row = (x: Due) => (
    <li key={x.id}>
      <Card className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold">{x.name} <span className="font-normal text-muted">· {everyText(x, t, lang)}</span></p>
            <p className="text-sm text-muted">{[x.area, stores.length > 1 ? (x.location_id ? storeName.get(x.location_id) : t('Every store')) : null, x.lastDone ? t('Last done {v0}', { v0: fmtDate(x.lastDone, dl) }) : t('Not done yet'), x.vendor].filter(Boolean).join(' · ')}</p>
          </div>
          <span className="text-end"><Badge tone={PILL[x.status][0]}>{t(PILL[x.status][1])}</Badge><span className="block text-xs text-muted">{x.is_active ? dueText(x, t, lang) : t('Paused')}</span></span>
        </div>
        {x.notes && <p className="text-sm text-muted">{x.notes}</p>}
        <div className="flex flex-col gap-1.5">
          {complete && x.is_active && (
            <details>
              <summary className="cursor-pointer font-semibold text-accent-strong">{t('Mark done')}</summary>
              <ActionForm action={markDone} className="mt-2 grid gap-2 sm:grid-cols-4">
                <input type="hidden" name="task_id" value={x.id} />
                <Field label={t('Done on')} htmlFor={`d-${x.id}`}><Input id={`d-${x.id}`} name="done_on" type="date" defaultValue={today} max={today} required /></Field>
                <Field label={t('Cost (optional)')} htmlFor={`c-${x.id}`}><Input id={`c-${x.id}`} name="cost" inputMode="decimal" className="num" placeholder="0.00" /></Field>
                <div className="sm:col-span-2"><Field label={t('Note (optional)')} htmlFor={`n-${x.id}`}><Input id={`n-${x.id}`} name="note" maxLength={300} /></Field></div>
                <div className="sm:col-span-4"><SubmitButton size="sm">{t('Save')}</SubmitButton></div>
              </ActionForm>
            </details>
          )}
          {x.history.length > 0 && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-muted">{t('History')} · {tn(t, lang, x.history.length, '{n} time', '{n} times')}{x.spentCents ? <> · <span className="num">{formatMoney(x.spentCents)}</span></> : ''}</summary>
              <ul className="mt-1 flex flex-col gap-1 text-sm">
                {x.history.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{fmtDate(h.done_on, dl)}{h.note ? ` · ${h.note}` : ''}</span>
                    <span className="flex items-center gap-2"><span className="num">{h.cost_cents ? formatMoney(h.cost_cents) : '—'}</span>
                      {manage && <ActionForm action={removeUpkeepItem} className="contents"><input type="hidden" name="kind" value="log" /><input type="hidden" name="id" value={h.id} /><SubmitButton variant="ghost" size="sm" aria-label={t('Remove the {v0} entry', { v0: fmtDate(h.done_on, dl) })}>{t('Remove')}</SubmitButton></ActionForm>}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {manage && (
            <details>
              <summary className="cursor-pointer text-sm font-semibold text-muted">{t('Edit')}</summary>
              <ActionForm action={saveTask} className="mt-2 flex flex-col gap-3"><TaskFields t={x} tr={t} stores={stores} today={today} /><div><SubmitButton size="sm">{t('Save changes')}</SubmitButton></div></ActionForm>
              <ActionForm action={removeUpkeepItem} className="mt-2"><input type="hidden" name="kind" value="task" /><input type="hidden" name="id" value={x.id} /><SubmitButton variant="danger" size="sm">{t('Delete this task and its history')}</SubmitButton></ActionForm>
            </details>
          )}
        </div>
      </Card>
    </li>
  );
  const group = (title: string, list: Due[]) => list.length ? <section className="flex flex-col gap-2"><Eyebrow>{title}</Eyebrow><ul className="flex flex-col gap-2">{list.map(row)}</ul></section> : null;

  return (
    <>
      <PageHeader title={t('Maintenance')} description={t('Recurring jobs for the store, when each is due and what upkeep has cost. Costs here are records only, not bills.')} />
      <ReadOnlyNotice show={can(ctx, 'tasks.manage') && !ctx.access.canWrite} />
      {tasks.length > 0 && (
        <div className="grid grid-cols-3 gap-3 max-[520px]:grid-cols-1">
          <Stat block={active.some((x) => x.status === 'late') ? 'coral' : undefined} label={t('Overdue')} value={String(active.filter((x) => x.status === 'late').length)} />
          <Stat label={t('Next 14 days')} value={String(active.filter((x) => x.days >= 0 && x.days <= 14).length)} />
          <Stat label={t('Spent {v0}', { v0: today.slice(0, 4) })} value={formatMoney(cost.year)} sub={t('{v0} this month', { v0: formatMoney(cost.month) })} />
        </div>
      )}
      {group(t('Overdue'), active.filter((x) => x.days < 0))}
      {group(t('Coming up (30 days)'), active.filter((x) => x.days >= 0 && x.days <= 30))}
      {group(t('Later'), active.filter((x) => x.days > 30))}
      {group(t('Paused'), paused)}

      {manage && suggestions.length > 0 && (
        <Card>
          <h2 className="text-lg font-bold">{tasks.length ? t('Suggested tasks') : t('Set up your maintenance schedule')}</h2>
          <p className="mt-1 text-sm text-muted">{t('Tap one to add it. Each starts as due now; mark it done or set when it was last done.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {suggestions.map((x) => (
              <ActionForm key={x.i} action={saveTask} className="contents" quiet>
                <input type="hidden" name="template" value={x.i} />
                <button type="submit" className="rounded-full bg-soft px-3.5 py-1.5 text-sm font-semibold hover:bg-line">+ {t(x.name)} <span className="font-normal text-muted">· {everyText(x, t, lang)}</span></button>
              </ActionForm>
            ))}
          </div>
        </Card>
      )}
      {manage && (
        <Card id="add">
          <h2 className="text-lg font-bold">{t('Add a task')}</h2>
          <ActionForm action={saveTask} className="mt-3 flex flex-col gap-3"><TaskFields tr={t} stores={stores} today={today} /><div><SubmitButton>{t('Add task')}</SubmitButton></div></ActionForm>
        </Card>
      )}
      {!manage && tasks.length === 0 && <Notice>{t('No maintenance tasks yet. A manager can add them.')}</Notice>}
    </>
  );
}
