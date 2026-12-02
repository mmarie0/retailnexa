'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { useT } from '@/lib/i18n/client';
import { applyOrder, moveKey, SIDE_COOKIE, type NavArea, type NavPage } from './nav';
import { saveNavOrder } from './nav-actions';
import { Icon } from './app-shell';

/** Remembers a collapsed side menu on this device (read by the layout so the page doesn't jump). */
export function rememberCollapsed(collapsed: boolean) {
  try {
    document.cookie = collapsed
      ? `${SIDE_COOKIE}=1; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax`
      : `${SIDE_COOKIE}=; path=/; max-age=0; samesite=lax`;
  } catch { /* cookies blocked: the menu still works, it just opens expanded next time */ }
}

/**
 * #231: the desktop side menu. Expanded by default, can be collapsed to icons.
 * "Edit order" lets the person drag sections (or use the move buttons with the
 * keyboard) and saves the order for this business. Sections are the ones the
 * person may already see; the saved order never adds one.
 */
export function SideMenu({ areas, more, order, setOrder, collapsed, setCollapsed, orgName }: {
  /** Sections this person may see that have at least one page, in the default order. */
  areas: NavArea[];
  more: NavPage[];
  order: string[];
  setOrder: (o: string[]) => void;
  collapsed: boolean;
  setCollapsed: (c: boolean) => void;
  orgName: string;
}) {
  const t = useT();
  const path = usePathname();
  const [editing, setEditing] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const shown = applyOrder(areas, order);
  const keys: string[] = shown.map((a) => a.key);
  const pagesOf = (a: NavArea) => (a.key === 'bills' ? [...a.pages.filter((p) => p.key !== 'more'), ...more] : a.pages);
  const firstHref = (a: NavArea) => pagesOf(a).find((p) => p.href)?.href;
  const on = (href: string) => (href === '/app' ? path === '/app' : path === href || path.startsWith(`${href}/`));

  const toggle = () => { const c = !collapsed; setCollapsed(c); rememberCollapsed(c); if (c) setEditing(false); };
  const save = (next: string[] | null) => start(async () => {
    const r = await saveNavOrder(next ?? []);
    setError(!r.ok);
    setSaid(r.ok ? t(next ? 'Menu order saved.' : 'Menu order reset.') : t('Couldn’t save the menu order. Please try again.'));
    if (r.ok) setEditing(false);
  });
  const move = (a: NavArea, by: number) => {
    const next = moveKey(keys, a.key, by);
    if (next === keys) return;
    setOrder(next);
    setSaid(t('{v0} moved to position {v1} of {v2}.', { v0: a.label, v1: next.indexOf(a.key) + 1, v2: next.length }));
  };

  const chevron = (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"
      className={cx('size-4', collapsed ? 'rtl:rotate-180' : 'ltr:rotate-180')}><path d="M9 6l6 6-6 6" /></svg>
  );

  return (
    <aside id="side-menu" aria-label={t('Side menu')} data-side-menu
      className={cx('fixed inset-y-0 start-0 z-30 hidden flex-col border-e border-soft bg-card lg:flex', collapsed ? 'w-16' : 'w-60')}>
      <div className={cx('flex items-center gap-2 px-3 pb-2 pt-4', collapsed && 'justify-center px-0')}>
        {!collapsed && <p dir="auto" className="min-w-0 flex-1 truncate text-start font-bold" title={orgName}>{orgName}</p>}
        <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-controls="side-menu-nav"
          aria-label={t(collapsed ? 'Expand menu' : 'Collapse menu')} title={t(collapsed ? 'Expand menu' : 'Collapse menu')}
          className="grid size-8 flex-none place-items-center rounded-lg text-muted hover:bg-soft hover:text-ink">{chevron}</button>
      </div>

      {collapsed ? (
        <nav id="side-menu-nav" aria-label={t('Sections')} className="flex flex-1 flex-col items-center gap-1 overflow-y-auto py-2">
          {shown.map((a) => {
            const href = firstHref(a);
            const cur = pagesOf(a).some((p) => p.href && on(p.href));
            return href ? (
              <Link key={a.key} href={href} title={a.label} aria-label={a.label} aria-current={cur ? 'page' : undefined}
                className={cx('grid size-10 place-items-center rounded-xl', cur ? 'bg-accent text-on-accent' : 'text-muted hover:bg-soft hover:text-ink')}>
                <Icon k={a.icon} className="size-[20px]" />
              </Link>
            ) : null;
          })}
        </nav>
      ) : editing ? (
        <div id="side-menu-nav" className="flex flex-1 flex-col overflow-y-auto px-2 py-2">
          <p className="px-2 pb-2 text-[12.5px] text-muted">{t('Drag sections into the order you want, or use the arrows.')}</p>
          <ol className="flex flex-col gap-1">
            {shown.map((a, i) => (
              <li key={a.key} draggable data-dragging={drag === a.key || undefined}
                onDragStart={(e) => { setDrag(a.key); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', a.key); }}
                onDragOver={(e) => {
                  if (!drag || drag === a.key) return;
                  e.preventDefault();
                  const next = moveKey(keys, drag, keys.indexOf(a.key) - keys.indexOf(drag));
                  if (next !== keys) setOrder(next);
                }}
                onDrop={(e) => e.preventDefault()}
                onDragEnd={() => { setDrag(null); }}
                className={cx('flex cursor-grab items-center gap-2 rounded-[10px] bg-soft/60 py-1.5 ps-2 pe-1 text-[14px] font-medium', drag === a.key && 'opacity-50 ring-2 ring-accent')}>
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-4 flex-none text-muted"><circle cx="9" cy="6" r="1.5" /><circle cx="15" cy="6" r="1.5" /><circle cx="9" cy="12" r="1.5" /><circle cx="15" cy="12" r="1.5" /><circle cx="9" cy="18" r="1.5" /><circle cx="15" cy="18" r="1.5" /></svg>
                <Icon k={a.icon} className="text-accent" />
                <span className="min-w-0 flex-1 truncate">{a.label}</span>
                <button type="button" onClick={() => move(a, -1)} disabled={i === 0} aria-label={t('Move {v0} up', { v0: a.label })}
                  className="grid size-7 place-items-center rounded-md text-muted hover:bg-card hover:text-ink disabled:opacity-30">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className="size-4"><path d="M6 15l6-6 6 6" /></svg>
                </button>
                <button type="button" onClick={() => move(a, 1)} disabled={i === shown.length - 1} aria-label={t('Move {v0} down', { v0: a.label })}
                  className="grid size-7 place-items-center rounded-md text-muted hover:bg-card hover:text-ink disabled:opacity-30">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true" className="size-4"><path d="M6 9l6 6 6-6" /></svg>
                </button>
              </li>
            ))}
          </ol>
          <div className="mt-3 flex flex-wrap gap-2 px-1">
            <button type="button" disabled={pending} onClick={() => save(keys)}
              className="rounded-[10px] bg-accent px-3 py-1.5 text-[13.5px] font-bold text-on-accent disabled:opacity-60">{t('Save order')}</button>
            <button type="button" disabled={pending} onClick={() => { setOrder(areas.map((a) => a.key)); save(null); }}
              data-side-edit className="rounded-[10px] px-3 py-1.5 text-[13.5px] font-semibold text-accent-strong hover:bg-soft disabled:opacity-60">{t('Reset to default order')}</button>
          </div>
        </div>
      ) : (
        <nav id="side-menu-nav" aria-label={t('All pages')} className="flex-1 overflow-y-auto px-2 pb-2">
          {shown.map((a) => (
            <div key={a.key} className="border-t border-soft py-1 first:border-t-0">
              <p className="flex items-center gap-1.5 px-2 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-[.08em] text-muted"><Icon k={a.icon} className="size-4 text-accent" />{a.label}</p>
              {pagesOf(a).map((p) => p.href ? (
                <Link key={p.key} href={p.href} aria-current={on(p.href) ? 'page' : undefined}
                  className={cx('flex items-center gap-2.5 rounded-[10px] px-2 py-[7px] text-[14px] font-medium', on(p.href) ? 'bg-accent-soft font-bold text-accent-strong' : 'hover:bg-soft')}>
                  <Icon k={p.icon} className="text-accent" /><span className="min-w-0 truncate">{p.label}</span>
                </Link>
              ) : (
                <span key={p.key} className="flex items-center gap-2.5 px-2 py-[7px] text-[14px] font-medium text-muted"><Icon k={p.icon} />{p.label}</span>
              ))}
            </div>
          ))}
        </nav>
      )}

      {!collapsed && !editing && (
        <div className="border-t border-soft px-2 py-2">
          <button type="button" onClick={() => { setSaid(''); setEditing(true); }}
            data-side-edit className="flex w-full items-center gap-2.5 rounded-[10px] px-2 py-[7px] text-start text-[13.5px] font-semibold text-accent-strong hover:bg-soft">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="size-[18px]"><path d="M8 6l-3-3-3 3M5 3v18M16 18l3 3 3-3M19 21V3" /></svg>
            {t('Edit menu order')}
          </button>
        </div>
      )}
      <p role="status" aria-live="polite" className={cx('px-3 text-[12.5px]', said ? 'pb-3' : 'sr-only', error ? 'text-late' : 'text-muted', collapsed && 'sr-only')}>{said}</p>
    </aside>
  );
}
