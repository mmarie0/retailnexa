'use client';
import './globals.css';
import { ErrorView } from '@/components/error-view';

/** Last resort when the root layout itself fails: it replaces the whole document, so it brings its own html and body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-dvh px-4">
        <ErrorView error={error} reset={reset} home="/" />
      </body>
    </html>
  );
}
