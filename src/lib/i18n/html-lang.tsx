'use client';
import { useEffect } from 'react';
import { dirOf, type Locale } from './config';
import { useT } from './client';

/** Mirrors the section's language onto <html> (screen readers, scrollbars, anything portaled to <body>); back to English on leaving. */
export function HtmlLang({ locale }: { locale: Locale }) {
  useEffect(() => {
    const h = document.documentElement;
    h.lang = locale;
    h.dir = dirOf(locale);
    return () => { h.lang = 'en'; h.dir = 'ltr'; };
  }, [locale]);
  return null;
}

export function SkipLink() {
  const t = useT();
  return <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">{t('Skip to content')}</a>;
}
