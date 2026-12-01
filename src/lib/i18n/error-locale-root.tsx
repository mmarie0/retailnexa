'use client';
import { useSyncExternalStore } from 'react';
import { dirOf, type Locale } from './config';
import { I18nProvider } from './client';
import { HtmlLang } from './html-lang';
import { ERROR_PAGE_AR, localeFromCookie } from './error-locale';

const noSubscribe = () => () => {};

/** rn_lang read in the browser; English on the server and during hydration, so the HTML matches. */
export function useCookieLocale(): Locale {
  return useSyncExternalStore(noSubscribe, () => localeFromCookie(document.cookie), () => 'en');
}

/** LocaleRoot for the root 404 and global-error: same wrapper, but the language comes from the browser. */
export function ErrorLocaleRoot({ children, setHtml = true }: { children: React.ReactNode; setHtml?: boolean }) {
  const locale = useCookieLocale();
  return (
    <div lang={locale} dir={dirOf(locale)} className="contents">
      {setHtml && <HtmlLang locale={locale} />}
      <I18nProvider locale={locale} dict={locale === 'ar' ? ERROR_PAGE_AR : null}>{children}</I18nProvider>
    </div>
  );
}
