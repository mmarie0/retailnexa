import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// #258: the Vercel free plan allows 100 deployments a day, and a preview build for
// every PR push used them up. Only `main` (production) deploys automatically now.
// Vercel matches keys with minimatch; `**` also covers branch names with a slash, and
// "if a branch matches multiple rules and at least one rule is true, a deployment will occur",
// so `main` still deploys.
const config = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8')) as {
  git?: { deploymentEnabled?: Record<string, boolean> | boolean };
  crons?: { path: string; schedule: string }[];
};

describe('vercel.json', () => {
  it('auto-deploys main only', () => {
    expect(config.git?.deploymentEnabled).toEqual({ '**': false, main: true });
  });

  it('keeps the daily crons', () => {
    expect(config.crons?.map((c) => c.path).sort()).toEqual([
      '/api/cron/demo-cleanup',
      '/api/cron/reconcile-billing',
      '/api/cron/recurring-bills',
    ]);
  });
});
