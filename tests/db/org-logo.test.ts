import { afterAll, describe, expect, it } from 'vitest';
import { addMember, as, closeDb, createOrg, createUser, expectDenied, setSubscription, sys, type TestUser } from './helpers';

// #230 Business logo: private org-logos bucket, one object per business at {org}/logo (migration 1500).
afterAll(closeDb);

const put = (u: TestUser, name: string) => as(u, `insert into storage.objects (bucket_id, name) values ('org-logos', $1) returning name`, [name]);
const read = (u: TestUser, org: string) => as(u, `select name from storage.objects where bucket_id = 'org-logos' and name = $1`, [`${org}/logo`]);
const touch = (u: TestUser, org: string) => as(u, `update storage.objects set metadata = '{"v":2}' where bucket_id = 'org-logos' and name = $1 returning name`, [`${org}/logo`]);
const del = (u: TestUser, org: string) => as(u, `delete from storage.objects where bucket_id = 'org-logos' and name = $1 returning name`, [`${org}/logo`]);
const denied = (p: Promise<unknown[]>) => expectDenied(p.then((r) => { if (!r.length) throw new Error('permission denied'); }));

describe('#230 org-logos bucket', () => {
  it('is private and only takes PNG, JPEG and WebP up to 1 MB', async () => {
    const [b] = await sys<{ public: boolean; file_size_limit: number; allowed_mime_types: string[] }>(
      `select public, file_size_limit::int as file_size_limit, allowed_mime_types from storage.buckets where id = 'org-logos'`);
    expect(b).toEqual({ public: false, file_size_limit: 1048576, allowed_mime_types: ['image/png', 'image/jpeg', 'image/webp'] });
  });

  it('owners and admins write their own logo; members read it; managers and other businesses cannot', async () => {
    const owner = await createUser('logo-owner');
    const admin = await createUser('logo-admin');
    const manager = await createUser('logo-manager');
    const viewer = await createUser('logo-viewer');
    const other = await createUser('logo-other-owner');
    const org = await createOrg(owner, 'Logo Co');
    const otherOrg = await createOrg(other, 'Other Co');
    await addMember(owner, org, admin, 'admin');
    await addMember(owner, org, manager, 'manager');
    await addMember(owner, org, viewer, 'viewer');

    // Only the fixed {org}/logo path: no user file names, no other folders, no other business.
    await expectDenied(put(owner, `${org}/my-logo.png`));
    await expectDenied(put(owner, `${org}/logo/x`));
    await expectDenied(put(owner, `${org}/logo.svg`));
    await expectDenied(put(owner, `not-a-uuid/logo`));
    await expectDenied(put(owner, `${otherOrg}/logo`));
    // Without org.manage, no upload.
    await expectDenied(put(manager, `${org}/logo`));
    await expectDenied(put(viewer, `${org}/logo`));

    expect(await put(owner, `${org}/logo`)).toEqual([{ name: `${org}/logo` }]);
    expect(await put(other, `${otherOrg}/logo`)).toEqual([{ name: `${otherOrg}/logo` }]);

    // Every member of the business reads it; the other business's owner doesn't.
    for (const u of [owner, admin, manager, viewer]) expect(await read(u, org)).toHaveLength(1);
    expect(await read(other, org)).toEqual([]);
    expect(await read(owner, otherOrg)).toEqual([]);

    // Replace (upsert) and remove: org.manage only, own business only.
    await denied(touch(manager, org));
    await denied(touch(other, org));
    expect(await touch(admin, org)).toHaveLength(1);
    await denied(del(viewer, org));
    await denied(del(other, org));
    expect(await del(admin, org)).toHaveLength(1);
    expect(await sys(`select name from storage.objects where bucket_id = 'org-logos' and name = $1`, [`${org}/logo`])).toEqual([]);

    // logo_updated_at follows the business profile rule (org.manage); members can read it.
    await as(owner, `update public.organizations set logo_updated_at = now() where id = $1`, [org]);
    expect((await as<{ v: string | null }>(viewer, `select logo_updated_at::text as v from public.organizations where id = $1`, [org]))[0].v).not.toBeNull();
    await denied(as(manager, `update public.organizations set logo_updated_at = null where id = $1 returning id`, [org]));
    await denied(as(other, `update public.organizations set logo_updated_at = null where id = $1 returning id`, [org]));
  });

  it('a read-only business cannot change its logo but members still see it', async () => {
    const owner = await createUser('logo-ro-owner');
    const org = await createOrg(owner, 'Read Only Logo Co');
    await put(owner, `${org}/logo`);
    await setSubscription(org, 'canceled');
    await denied(touch(owner, org));
    await denied(del(owner, org));
    await expectDenied(put(owner, `${org}/logo`));
    expect(await read(owner, org)).toHaveLength(1);
  });

  it('anon and a disabled member can neither read nor write the logo', async () => {
    const owner = await createUser('logo-gone-owner');
    const gone = await createUser('logo-gone-admin');
    const org = await createOrg(owner, 'Gone Logo Co');
    const mid = await addMember(owner, org, gone, 'admin');
    expect(await put(owner, `${org}/logo`)).toHaveLength(1);
    expect(await read(gone, org)).toHaveLength(1);

    await sys(`update public.memberships set status = 'disabled' where id = $1`, [mid]);
    expect(await read(gone, org)).toEqual([]);
    await denied(touch(gone, org));
    await denied(del(gone, org));
    await expectDenied(put(gone, `${org}/logo`));
    await denied(as(gone, `update public.organizations set logo_updated_at = null where id = $1 returning id`, [org]));

    const anon = { kind: 'anon' } as const;
    expect(await as(anon, `select name from storage.objects where bucket_id = 'org-logos'`)).toEqual([]);
    await expectDenied(as(anon, `insert into storage.objects (bucket_id, name) values ('org-logos', $1)`, [`${org}/logo`]));
    await denied(as(anon, `update storage.objects set metadata = '{}' where bucket_id = 'org-logos' returning name`));
    await denied(as(anon, `delete from storage.objects where bucket_id = 'org-logos' returning name`));

    // The owner's logo is untouched by all of the above.
    expect(await read(owner, org)).toHaveLength(1);
  });

  it('does not change item-images or invoices access', async () => {
    const owner = await createUser('logo-ws-owner');
    const org = await createOrg(owner, 'Logo WS Co', 'wholesale');
    await expectDenied(as(owner, `insert into storage.objects (bucket_id, name) values ('item-images', $1)`, [`${org}/logo`]));
    expect(await as(owner, `select name from storage.objects where bucket_id in ('item-images', 'invoices')`)).toEqual([]);
  });
});
