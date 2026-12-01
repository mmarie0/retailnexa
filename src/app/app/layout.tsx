import Link from 'next/link';
import { LocaleRoot } from '@/lib/i18n/locale-root';
import { Tx } from '@/components/tx';
import { cookies } from 'next/headers';
import { THEME_COOKIE, themeFrom } from '@/lib/themes';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { isPermission } from '@/lib/auth/permissions';
import { Notice, Select, buttonClass, cx } from '@/components/ui';
import { AppShell } from './app-shell';
import { FAB, SIDE_COOKIE, cleanOrder, visibleAreas, visibleMore } from './nav';
import { switchOrganization } from './org-actions';
import { getLocale, getT } from '@/lib/i18n/server';
import { logoSrc } from '@/lib/branding/logo';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const t = await getT();
  const locale = await getLocale();
  const ctx = await getOrgContext();
  const has = (p: string) => isPermission(p) && can(ctx, p);
  // Menu names are translated here; the shell shows them as given.
  const tr = <P extends { label: string }>(p: P): P => ({ ...p, label: t(p.label) });
  const areas = visibleAreas(has, ctx.org.businessType).map((a) => ({ ...tr(a), pages: a.pages.map(tr) }));
  const more = visibleMore(has).map(tr);
  const sb = await getSupabase();
  const [{ data: orgRow }, { data: navRow }] = await Promise.all([
    sb.from('organizations').select('timezone, is_demo, logo_updated_at').eq('id', ctx.org.id).maybeSingle(),
    // #231: this person's side menu order here (RLS: own rows only). Missing or unreadable = default order.
    sb.from('nav_preferences').select('area_order').eq('user_id', ctx.user.id).eq('organization_id', ctx.org.id).maybeSingle(),
  ]);
  const today = new Date().toLocaleDateString(locale === 'ar' ? 'ar-u-nu-latn' : 'en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: orgRow?.timezone ?? 'America/New_York' });
  // Add-button permissions the shell needs to pick the button for the current page (it follows client navigation).
  const fabPerms = ctx.access.canWrite ? [...new Set(Object.values(FAB).flatMap((f) => (f && has(f.perm) ? [f.perm] : [])))] : [];

  const switcher = ctx.orgs.length > 1 ? (
    <form action={switchOrganization} className="mt-2 flex gap-2">
      {/* #222: dir="auto" lays a Latin name out left-to-right even in Arabic, so in RTL its start stays
          visible and any clipping happens at its end; the name takes the free width, the button never shrinks it. */}
      <Select name="org" defaultValue={ctx.org.id} aria-label={t('Switch business')} dir="auto" className="min-w-0 flex-1 py-1.5 text-sm">
        {ctx.orgs.map((o) => <option key={o.id} value={o.id} dir="auto">{o.name}</option>)}
      </Select>
      <button className={cx(buttonClass('secondary', 'sm'), 'shrink-0')}>{t('Go')}</button>
    </form>
  ) : undefined;

  const notice = ctx.access.notice;
  const jar = await cookies();
  const theme = themeFrom(jar.get(THEME_COOKIE)?.value);
  const navOrder = navRow ? cleanOrder(navRow.area_order) : null;
  return (
    <LocaleRoot>
    <AppShell theme={theme} areas={areas} more={more} orgName={ctx.org.name} logoSrc={logoSrc(ctx.org.id, orgRow?.logo_updated_at)} orgSwitcher={switcher} email={ctx.user.email} today={today} fabPerms={fabPerms} navOrder={navOrder} sideCollapsed={jar.get(SIDE_COOKIE)?.value === '1'}>
      {orgRow?.is_demo && <Notice tone="info">{t('Demo account: every name and number here is made up.')}</Notice>}
      {notice && (
        <Notice tone={notice.tone} action={can(ctx, 'billing.view') && <Link href="/app/billing" className={buttonClass('secondary', 'sm')}>{t('Go to billing')}</Link>}>
          <Tx text={notice.message} />
        </Notice>
      )}
      {children}
    </AppShell>
  </LocaleRoot>
  );
}
