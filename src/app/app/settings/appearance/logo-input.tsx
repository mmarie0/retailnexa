'use client';
import { logoSizeProblem } from '@/lib/branding/logo';
import { useT } from '@/lib/i18n/client';

/** #230: the logo file picker. Refuses a file over 1 MB in the browser so it never reaches the server. */
export function LogoInput({ label }: { label: string }) {
  const t = useT();
  return (
    <input type="file" name="logo" required accept="image/png,image/jpeg,image/webp" aria-label={label}
      onChange={(e) => {
        const input = e.currentTarget;
        const problem = logoSizeProblem(input.files?.[0]?.size ?? 0);
        input.setCustomValidity(problem ? t(problem) : '');
        if (problem) input.reportValidity();
      }}
      className="max-w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-soft file:px-3 file:py-1.5 file:font-semibold" />
  );
}
