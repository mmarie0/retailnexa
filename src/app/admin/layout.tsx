import { LocaleRoot } from '@/lib/i18n/locale-root';

/** Reads the visitor's language here, not in the root layout (#190). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <LocaleRoot>{children}</LocaleRoot>;
}
