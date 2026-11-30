import { dirOf } from './config';
import { I18nProvider } from './client';
import { HtmlLang, SkipLink } from './html-lang';
import { dictFor, getLocale } from './server';

/**
 * Language for a signed-in or auth section: reads the rn_lang cookie, so it lives in that
 * section's layout, never in the root layout. A cookie read in the root layout makes every
 * route dynamic, including the cached marketing pages (#190). Marketing pages are English
 * for now and stay static.
 */
export async function LocaleRoot({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <div lang={locale} dir={dirOf(locale)} className="contents">
      <HtmlLang locale={locale} />
      <I18nProvider locale={locale} dict={dictFor(locale)}>
        <SkipLink />
        {children}
      </I18nProvider>
    </div>
  );
}
