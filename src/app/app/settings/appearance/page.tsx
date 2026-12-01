import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { can, getOrgContext, getSupabase } from '@/lib/auth/context';
import { ActionForm } from '@/components/action-form';
import { Card, Eyebrow, PageHeader, cx } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { THEMES, THEME_COOKIE, themeFrom } from '@/lib/themes';
import { logoSrc } from '@/lib/branding/logo';
import { removeLogo, setTheme, uploadLogo } from './actions';
import { LanguageSwitch } from '@/components/language-switch';
import { getT } from '@/lib/i18n/server';

export const metadata: Metadata = { title: 'Appearance' };

/** #116 Themes: 4 light and 4 dark, picked per person and saved on this device. #230 Business logo. */
export default async function AppearancePage() {
  const t = await getT();
  const ctx = await getOrgContext();
  const { data: org } = await (await getSupabase()).from('organizations').select('logo_updated_at').eq('id', ctx.org.id).maybeSingle();
  const logo = logoSrc(ctx.org.id, org?.logo_updated_at);
  const canLogo = can(ctx, 'org.manage') && ctx.access.canWrite;
  const cur = themeFrom((await cookies()).get(THEME_COOKIE)?.value);
  const opt = (th: (typeof THEMES)[number]) => (
    <ActionForm key={th.id} action={setTheme} className="contents" quiet>
      <input type="hidden" name="theme" value={th.id} />
      <button type="submit" aria-pressed={cur === th.id}
        className={cx('flex items-center gap-3 rounded-[16px] bg-card p-3 text-start shadow-[var(--shadow-card)]', cur === th.id && 'ring-2 ring-accent')}>
        <span aria-hidden className="flex h-12 w-16 flex-none items-end gap-0.5 overflow-hidden rounded-lg p-1" style={{ background: th.sw[0] }}>
          <i className="w-1/3 rounded-sm" style={{ background: th.sw[1], height: '70%' }} /><i className="w-1/3 rounded-sm" style={{ background: th.sw[2], height: '45%' }} /><i className="w-1/3 rounded-sm" style={{ background: th.sw[3], height: '25%' }} />
        </span>
        <span className="font-semibold">{t(th.name)}{cur === th.id ? <span className="block text-xs font-normal text-muted">{t('In use')}</span> : null}</span>
      </button>
    </ActionForm>
  );
  return (
    <>
      <PageHeader title={t('Appearance')} description={t('Pick the colours for RetailNexa. Saved on this device; everyone who uses the app picks their own.')} />
      <Eyebrow>{t('Business logo')}</Eyebrow>
      <Card className="flex flex-col gap-3">
        <p className="text-sm text-muted">{t('Shown at the top of the page for everyone in this business. PNG, JPG or WebP, up to 1 MB. Without a logo, the RetailNexa mark is shown.')}</p>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element -- private per-business file served by /app/logo
          <img src={logo} alt={t('Current logo')} className="h-14 w-auto max-w-[240px] self-start rounded-lg bg-soft object-contain p-1" />
        ) : <p className="text-sm">{t('No logo yet.')}</p>}
        {canLogo ? (
          <div className="flex flex-wrap items-start gap-3">
            <ActionForm action={uploadLogo} className="flex flex-wrap items-center gap-2">
              <input type="file" name="logo" required accept="image/png,image/jpeg,image/webp" aria-label={t('Logo file')}
                className="max-w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-soft file:px-3 file:py-1.5 file:font-semibold" />
              <SubmitButton size="sm" pendingText={t('Uploading…')}>{logo ? t('Replace logo') : t('Upload logo')}</SubmitButton>
            </ActionForm>
            {logo && (
              <ActionForm action={removeLogo}>
                <SubmitButton size="sm" variant="secondary" pendingText={t('Working…')}>{t('Remove logo')}</SubmitButton>
              </ActionForm>
            )}
          </div>
        ) : <p className="text-sm text-muted">{t('Only the owner, or someone allowed to edit the business profile, can change the logo.')}</p>}
      </Card>
      <Eyebrow>{t('Language')}</Eyebrow>
      <LanguageSwitch />
      <Eyebrow>{t('Light')}</Eyebrow>
      <div className="grid grid-cols-2 gap-3">{THEMES.filter((t) => t.mode === 'light').map(opt)}</div>
      <Eyebrow>{t('Dark')}</Eyebrow>
      <div className="grid grid-cols-2 gap-3">{THEMES.filter((t) => t.mode === 'dark').map(opt)}</div>
    </>
  );
}
