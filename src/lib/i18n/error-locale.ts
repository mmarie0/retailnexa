import { LANG_COOKIE, isLocale, type Dict, type Locale } from './config';

/**
 * The language for the two pages that sit outside every section layout: global-error
 * (it replaces the whole document) and the root 404. Neither can read the cookie on the
 * server without making the marketing pages dynamic (#190), so the browser reads rn_lang
 * (it isn't httpOnly) and the page switches after hydration.
 */
export function localeFromCookie(cookie: string | null | undefined): Locale {
  for (const part of (cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0 || part.slice(0, i).trim() !== LANG_COOKIE) continue;
    const v = part.slice(i + 1).trim();
    return isLocale(v) ? v : 'en';
  }
  return 'en';
}

/**
 * Just the phrases ErrorView and NotFoundView show, so these pages don't ship the whole
 * Arabic dictionary to the browser. A unit test keeps each one equal to ar.ts.
 */
export const ERROR_PAGE_AR: Dict = {
  'Something went wrong': 'حدث خطأ ما',
  'Try again': 'حاول مرة أخرى',
  'Go to the start page': 'الذهاب إلى صفحة البداية',
  'This page couldn’t load. Nothing you entered was lost unless you were saving. Try again; if it keeps happening, contact us and mention the reference below.':
    'تعذّر تحميل هذه الصفحة. لم يُفقد شيء مما أدخلته إلا إذا كنت تحفظ في تلك اللحظة. حاول مرة أخرى؛ وإذا تكرر ذلك فتواصل معنا واذكر الرقم المرجعي أدناه.',
  'Reference: {v0}': 'الرقم المرجعي: {v0}',
  'Page not found': 'الصفحة غير موجودة',
  'This page doesn’t exist, or you don’t have access to it.': 'هذه الصفحة غير موجودة، أو ليست لديك صلاحية للوصول إليها.',
};
