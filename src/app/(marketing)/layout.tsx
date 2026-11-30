import { SiteHeader } from '@/components/marketing/site-header';
import { SiteFooter } from '@/components/marketing/site-footer';
import { paymentsOpen } from '@/lib/billing/open';
import { SkipLink } from '@/lib/i18n/html-lang';

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SkipLink />
      <SiteHeader paymentsOpen={paymentsOpen()} />
      <main id="main">{children}</main>
      <SiteFooter />
    </>
  );
}
