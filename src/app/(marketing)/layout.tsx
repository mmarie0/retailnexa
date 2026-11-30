import { SiteHeader } from '@/components/marketing/site-header';
import { SiteFooter } from '@/components/marketing/site-footer';
import { paymentsOpen } from '@/lib/billing/open';

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader paymentsOpen={paymentsOpen()} />
      <main id="main">{children}</main>
      <SiteFooter />
    </>
  );
}
