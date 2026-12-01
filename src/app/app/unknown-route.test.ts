import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import UnknownAppPage from './[...slug]/page';

/** QA S2 on #249: a bad /app/... URL showed the root 404 with no app menu, and its button went to the marketing site. */
describe('unknown /app/... address', () => {
  it('the catch-all calls notFound(), so app/not-found.tsx renders inside the app layout', () => {
    let digest = '';
    try { UnknownAppPage(); } catch (e) { digest = String((e as { digest?: string }).digest ?? ''); }
    expect(digest).toMatch(/404/);
  });
  it('the app 404 sends people back to /app', () => {
    expect(fs.readFileSync('src/app/app/not-found.tsx', 'utf8')).toMatch(/<NotFoundView home="\/app" \/>/);
  });
});
