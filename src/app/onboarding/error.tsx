'use client';
import { ErrorView } from '@/components/error-view';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorView error={error} reset={reset} home="/onboarding" />;
}
