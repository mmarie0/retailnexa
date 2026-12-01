import { afterAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, addMember, expectDenied, closeDb } from './helpers';

// #231: side menu order, per person and per business (migration 1600).
afterAll(closeDb);

const save = (u: Parameters<typeof as>[0], userId: string, org: string, order: (string | null)[]) =>
  as(u, `insert into public.nav_preferences (user_id, organization_id, area_order) values ($1, $2, $3)
         on conflict (user_id, organization_id) do update set area_order = excluded.area_order`, [userId, org, order]);
const mine = (u: Parameters<typeof as>[0]) => as<{ organization_id: string; user_id: string; area_order: string[] }>(u, `select organization_id, user_id, area_order from public.nav_preferences`);

describe('#231 nav_preferences', () => {
  it('a person reads and writes only their own order, per business', async () => {
    const owner = await createUser('nav-owner');
    const org = await createOrg(owner, 'Nav Co');
    const org2 = await createOrg(owner, 'Nav Two');
    const emp = await createUser('nav-emp');
    await addMember(owner, org, emp, 'employee');

    await save(owner, owner.id, org, ['sales', 'home']);
    await save(owner, owner.id, org2, ['books']);
    await save(emp, emp.id, org, ['upkeep']);
    // Upsert replaces the person's own row.
    await save(owner, owner.id, org, ['staff', 'sales', 'home']);

    expect((await mine(owner)).map((r) => [r.organization_id, r.area_order]).sort()).toEqual([[org, ['staff', 'sales', 'home']], [org2, ['books']]].sort());
    expect((await mine(emp)).map((r) => r.area_order)).toEqual([['upkeep']]);

    // Nobody can write or change a row for someone else, even in their own business.
    await expectDenied(save(emp, owner.id, org, ['home']));
    await expectDenied(save(owner, emp.id, org, ['home']));
    expect(await as(owner, `update public.nav_preferences set area_order = '{home}' where user_id = $1 returning 1`, [emp.id])).toEqual([]);
    expect(await as(owner, `delete from public.nav_preferences where user_id = $1 returning 1`, [emp.id])).toEqual([]);
    expect((await sys<{ area_order: string[] }>(`select area_order from public.nav_preferences where user_id = $1`, [emp.id]))[0].area_order).toEqual(['upkeep']);

    // Deleting your own row resets to the default order.
    expect(await as(emp, `delete from public.nav_preferences where user_id = $1 returning 1`, [emp.id])).toHaveLength(1);
  });

  it("another business's member, a disabled member and anon get nothing", async () => {
    const owner = await createUser('nav-o2');
    const org = await createOrg(owner, 'Nav Three');
    const stranger = await createUser('nav-stranger');
    await createOrg(stranger, 'Stranger Co');
    await save(owner, owner.id, org, ['home']);

    expect(await mine(stranger)).toEqual([]);
    await expectDenied(save(stranger, stranger.id, org, ['home']));

    const gone = await createUser('nav-gone');
    const mid = await addMember(owner, org, gone, 'manager');
    await save(gone, gone.id, org, ['bills']);
    await sys(`update public.memberships set status = 'disabled' where id = $1`, [mid]);
    expect(await mine(gone)).toEqual([]);
    await expectDenied(save(gone, gone.id, org, ['home']));

    await expectDenied(as({ kind: 'anon' }, `select * from public.nav_preferences`), /permission denied/);
  });

  it('stores only a short list of plain section keys', async () => {
    const owner = await createUser('nav-o3');
    const org = await createOrg(owner, 'Nav Four');
    for (const bad of [[], ['Home'], ['a,b'], ['home', null], ['<script>'], Array.from({ length: 21 }, () => 'home'), ['x'.repeat(30)]]) {
      await expectDenied(save(owner, owner.id, org, bad), /check constraint|violates/);
    }
  });
});
