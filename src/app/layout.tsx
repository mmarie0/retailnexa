import type { Metadata, Viewport } from 'next';
import './globals.css';
import { siteUrl } from '@/lib/env';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  applicationName: 'Rivascale',
  title: { default: 'Rivascale — sales, bills and bookkeeping for retail and wholesale', template: '%s · Rivascale' },
  description: 'One place for daily sales, vendor bills, inventory, staff, wholesale ordering and double-entry bookkeeping. Built for independent retail stores and wholesale distributors.',
  openGraph: {
    siteName: 'Rivascale',
    title: 'Rivascale — sales, bills and bookkeeping for retail and wholesale',
    description: 'One place for daily sales, vendor bills, inventory, staff, wholesale ordering and double-entry bookkeeping. Built for independent retail stores and wholesale distributors.',
    type: 'website',
  },
  twitter: {
    card: 'summary',
    title: 'Rivascale — sales, bills and bookkeeping for retail and wholesale',
    description: 'One place for daily sales, vendor bills, inventory, staff, wholesale ordering and double-entry bookkeeping. Built for independent retail stores and wholesale distributors.',
  },
};

export const viewport: Viewport = { themeColor: '#ddeffc', width: 'device-width', initialScale: 1 };

// No cookies or headers here (#190): reading the language cookie in the root layout would make
// every route dynamic, so the marketing pages' daily cache (revalidate) would do nothing.
// Sections that speak Arabic read the language in their own layout through <LocaleRoot>.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
