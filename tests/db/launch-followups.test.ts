import { afterAll, describe, expect, it } from 'vitest';
import { as, sys, createUser, createOrg, expectDenied, closeDb, type TestUser } from './helpers';

// Launch follow-ups (#79, migration 1400).
afterAll(closeDb);

const call = <T = Record<string, unknown>>(u: TestUser, fn: string, args: unknown[], casts: string[]) =>
  as<T>(u, `select public.${fn}(${casts.map((c, i) => `$${i + 1}::${c}`).join(', ')}) as r`, args);
const one = async (u: TestUser, fn: string, args: unknown[], casts: string[]) => (await call<{ r: string }>(u, fn, args, casts))[0].r;
const j = (v: unknown) => JSON.stringify(v);
const PAY = ['uuid', 'uuid', 'date', 'bigint', 'text', 'text', 'text', 'date'];
const ID2 = ['uuid', 'uuid'];

describe('#208 follow-up: Undo deposit is only for checks and cash', () => {
  it('refuses ACH/Zelle/card/other, still undoes checks, and an auto-deposited plan receipt can be undone directly', async () => {
    const owner = await createUser('lf-dep-owner');
    const org = await createOrg(owner, 'Deposit Co', 'wholesale');
    const cust = await one(owner, 'save_customer', [org, null, j({ name: 'Corner Mart', terms: 30 })], ['uuid', 'uuid', 'jsonb']);
    const item = await one(owner, 'save_item', [org, null, j({ name: 'Box', price_cents: 1000 })], ['uuid', 'uuid', 'jsonb']);
    const inv = await one(owner, 'create_customer_invoice', [org, j({ customer_id: cust, invoice_date: '2026-10-01', terms: 15, lines: [{ item_id: item, qty: 10, price_cents: 1000 }] })], ['uuid', 'jsonb']);
    const dep = async (id: string) => (await sys<{ d: string | null }>(`select deposit_date::text as d from public.customer_payments where id = $1`, [id]))[0]?.d;

    // Non-check/cash payments get a deposit date automatically, and it can't be undone.
    for (const method of ['ach', 'zelle', 'card', 'other']) {
      await call(owner, 'record_customer_payment', [org, inv, '2026-11-01', 100, method, null, null, null], PAY);
      const [{ id }] = await sys<{ id: string }>(`select id from public.customer_payments where invoice_id = $1 and method = $2`, [inv, method]);
      expect(await dep(id)).toBe('2026-11-01');
      await expectDenied(call(owner, 'unmark_payment_deposited', [org, id], ID2), /only checks and cash/);
      expect(await dep(id)).toBe('2026-11-01');
    }

    // A deposited check can still be undone.
    await call(owner, 'record_customer_payment', [org, inv, '2026-11-01', 100, 'check', '55', null, '2026-11-02'], PAY);
    const [{ id: chk }] = await sys<{ id: string }>(`select id from public.customer_payments where invoice_id = $1 and method = 'check'`, [inv]);
    expect(await dep(chk)).toBe('2026-11-02');
    expect(Number(await one(owner, 'unmark_payment_deposited', [org, chk], ID2))).toBe(1);
    expect(await dep(chk)).toBeNull();

    // A plan receipt paid by ACH is "deposited" automatically; that no longer blocks undoing the receipt.
    await call(owner, 'add_expected_payments', [org, cust, j([{ due_date: '2026-11-20', amount_cents: 300, method: 'ach' }])], ['uuid', 'uuid', 'jsonb']);
    const [{ id: e }] = await sys<{ id: string }>(`select id from public.expected_payments where customer_id = $1`, [cust]);
    await call(owner, 'receive_expected_payment', [org, e, '2026-11-09', null, null, null, null], ['uuid', 'uuid', 'date', 'bigint', 'text', 'text', 'date']);
    const [part] = await sys<{ id: string; method: string; d: string }>(`select id, method, deposit_date::text as d from public.customer_payments where expected_payment_id = $1`, [e]);
    expect(part).toMatchObject({ method: 'ach', d: '2026-11-09' });
    await expectDenied(call(owner, 'unmark_payment_deposited', [org, part.id], ID2), /only checks and cash/);
    await call(owner, 'delete_customer_payment', [org, part.id], ID2);
    expect(await sys(`select id from public.customer_payments where expected_payment_id = $1`, [e])).toEqual([]);
    expect((await sys(`select status from public.expected_payments where id = $1`, [e]))[0].status).toBe('expected');

    // A plan receipt paid by check that's deposited still has to have its deposit undone first (#208).
    await call(owner, 'add_expected_payments', [org, cust, j([{ due_date: '2026-11-25', amount_cents: 200, check_no: '77' }])], ['uuid', 'uuid', 'jsonb']);
    const [{ id: e2 }] = await sys<{ id: string }>(`select id from public.expected_payments where customer_id = $1 and due_date = '2026-11-25'`, [cust]);
    await call(owner, 'receive_expected_payment', [org, e2, '2026-11-09', null, null, null, '2026-11-10'], ['uuid', 'uuid', 'date', 'bigint', 'text', 'text', 'date']);
    const [cpart] = await sys<{ id: string }>(`select id from public.customer_payments where expected_payment_id = $1`, [e2]);
    expect(await dep(cpart.id)).toBe('2026-11-10');
    await expectDenied(call(owner, 'delete_customer_payment', [org, cpart.id], ID2), /undo the deposit first/);
    expect(Number(await one(owner, 'unmark_payment_deposited', [org, cpart.id], ID2))).toBe(1);
    await call(owner, 'delete_customer_payment', [org, cpart.id], ID2);
    expect((await sys(`select status from public.expected_payments where id = $1`, [e2]))[0].status).toBe('expected');
  });
});

describe('#215 follow-up: a superadmin’s demo businesses don’t count toward the 5-business limit', () => {
  it('leftover demos never block making another, while real businesses still count', async () => {
    const sa = await createUser('lf-demo-sa');
    await sys(`insert into auth.mfa_factors (user_id, status) values ($1, 'verified')`, [sa.id]);
    await sys(`insert into public.platform_admins (user_id, role) values ($1, 'superadmin')`, [sa.id]);
    const saa = { ...sa, aal: 'aal2' as const };
    const create = async (name: string) =>
      (await as<{ id: string }>(saa, `select public.create_organization($1, 'retail'::public.business_type) as id`, [name]))[0].id;

    // Three real businesses, then demos whose seed "failed" (never marked seeded) pile up past five.
    for (let i = 1; i <= 3; i++) await create(`Real ${i}`);
    for (let i = 1; i <= 4; i++) {
      const demo = await create(`Demo ${i}`);
      await as(saa, `select public.admin_mark_demo($1)`, [demo]);
    }
    expect(Number((await sys(`select count(*) as n from public.organizations where created_by = $1`, [sa.id]))[0].n)).toBe(7);
    // Still room for two more real ones; the sixth real business is refused.
    await create('Real 4');
    await create('Real 5');
    await expectDenied(create('Real 6'), /organization limit reached/);
  });

  it('a regular owner’s limit is unchanged', async () => {
    const owner = await createUser('lf-limit-owner');
    for (let i = 1; i <= 5; i++) await createOrg(owner, `Shop ${i}`, 'retail');
    await expectDenied(as(owner, `select public.create_organization('Shop 6', 'retail'::public.business_type)`), /organization limit reached/);
  });
});
