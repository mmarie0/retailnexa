'use client';
import './globals.css';
import { ErrorView } from '@/components/error-view';
import { dirOf } from '@/lib/i18n/config';
import { ErrorLocaleRoot, useCookieLocale } from '@/lib/i18n/error-locale-root';

/**
 * Last resort when the root layout itself fails: it replaces the whole document, so it brings its own
 * html and body. No section layout runs here, so the language comes from the rn_lang cookie in the browser.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = useCookieLocale();
  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body className="min-h-dvh px-4">
        <ErrorLocaleRoot setHtml={false}>
          <ErrorView error={error} reset={reset} home="/" />
        </ErrorLocaleRoot>
      </body>
    </html>
  );
}
