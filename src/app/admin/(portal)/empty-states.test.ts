import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Launch checklist (empty states): the platform admin's announcement list and audit log
// say so when there is nothing to show, instead of rendering a blank list or an empty table.
let rows: unknown[] = [];
function query() {
  const q = {
    select: () => q, order: () => q, eq: () => q, range: () => q,
    limit: () => q,
    then: (ok: (v: { data: unknown[] }) => unknown) => Promise.resolve({ data: rows }).then(ok),
  };
  return q;
}
vi.mock('@/lib/auth/context', () => ({ getAdminContext: async () => ({ supabase: { from: () => query() } }) }));
vi.mock('../actions', () => ({ createAnnouncement: async () => {}, endAnnouncement: async () => {} }));

const { default: AnnouncementsPage } = await import('./announcements/page');
const { default: AdminAuditPage } = await import('./audit/page');
const audit = async (sp: Record<string, string> = {}) =>
  renderToStaticMarkup(await AdminAuditPage({ searchParams: Promise.resolve(sp), params: Promise.resolve({}) } as never));

describe('admin empty states', () => {
  beforeEach(() => { rows = []; });

  it('announcements: no announcements yet, and the publish form is still there', async () => {
    const html = renderToStaticMarkup(await AnnouncementsPage());
    expect(html).toContain('No announcements yet');
    expect(html).toContain('Publish');
    expect(html).not.toContain('<ul');
  });

  it('announcements: a list when there are some', async () => {
    rows = [{ id: 'a1', title: 'Maintenance', body: 'Tonight', severity: 'info', starts_at: '2026-01-01T00:00:00Z', ends_at: '2026-01-02T00:00:00Z' }];
    const html = renderToStaticMarkup(await AnnouncementsPage());
    expect(html).toContain('Maintenance');
    expect(html).not.toContain('No announcements yet');
  });

  it('audit log: says which empty case it is, and draws no empty table', async () => {
    expect(await audit()).toContain('No entries yet');
    expect(await audit({ actor: 'stripe' })).toContain('No entries for this filter');
    const older = await audit({ page: '2' });
    expect(older).toContain('No older entries');
    expect(older).toContain('Newer');
    expect(older).not.toContain('<table');
  });

  it('audit log: the table when there are entries', async () => {
    rows = [{ id: 1, created_at: '2026-12-01T12:00:00Z', organization_id: null, actor_user_id: null, actor_type: 'system', action: 'org.created', target_type: null, target_id: null, metadata: null }];
    const html = await audit();
    expect(html).toContain('<table');
    expect(html).toContain('org.created');
    expect(html).not.toContain('No entries yet');
  });
});
