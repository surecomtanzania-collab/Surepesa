import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/lib/password';
import { prisma } from '../src/lib/prisma';

const hasDb = Boolean(process.env.DATABASE_URL);
let server: Server;
let base: string;

async function call(path: string, body?: unknown, bearer?: string) {
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
}

/** A fresh sandbox control number, so runs never share a bill. */
const bill = (ending: string) => `990${String(randomInt(1_000_000)).padStart(6, '0')}${ending}`;
const quote = async (ending: string) => {
  const r = await call('/v1/routing/bills', { controlNumber: bill(ending) });
  expect(r.status).toBe(201);
  return r.body;
};
const confirmNow = (token: string) => prisma.routingSimulation.update({ where: { token }, data: { confirmDueAt: new Date(0) } });

async function staff(role: 'SUPER_ADMIN' | 'FINANCE' | 'SUPPORT') {
  const email = `routing-${randomUUID()}@example.test`;
  const password = randomBytes(18).toString('base64url');
  await prisma.adminUser.create({ data: { email, fullName: 'Test Routing Staff', passwordHash: await hashPassword(password), role } });
  return (await call('/admin/v1/auth/login', { email, password })).body.token as string;
}

beforeAll(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

it('serves the bill page and its assets under the default CSP', async () => {
  const html = await (await fetch(`${base}/pay/bill`)).text();
  expect(html).toContain('Simulation only');
  expect(html).not.toMatch(/<script(?![^>]*src=)/);
  const js = await (await fetch(`${base}/pay/assets/bill.js`)).text();
  expect(() => new Function(js)).not.toThrow();
  expect((await fetch(`${base}/pay/assets/bill.css`)).headers.get('content-type')).toContain('text/css');
});

describe.skipIf(!hasDb)('simulated government bill payment (database)', () => {
  it('quotes, approves once, confirms later and only then gives a receipt', async () => {
    const q = await quote('112');
    expect(q.status).toBe('QUOTED');
    expect(q.options.filter((o: any) => o.cheapest).map((o: any) => o.source)).toEqual(['BANK_ACCOUNT']);
    // What we pay partners and what we keep must never reach the payer.
    expect(JSON.stringify(q)).not.toMatch(/margin|cost|routes|execution|collection/i);

    const [a, b] = await Promise.all([1, 2].map(() => call(`/v1/routing/bills/${q.token}/approve`, { source: 'MPESA' })));
    expect([a!.status, b!.status]).toEqual([200, 200]);
    expect(a!.body.status).toBe('PROCESSING');
    expect(a!.body.payment.receiptNumber).toBeNull();

    // Approving again with another source cannot change or repeat the payment.
    expect((await call(`/v1/routing/bills/${q.token}/approve`, { source: 'BANK_ACCOUNT' })).body.payment.source).toBe('MPESA');

    await confirmNow(q.token);
    const paid = (await call(`/v1/routing/bills/${q.token}`)).body;
    expect(paid.status).toBe('CONFIRMED');
    expect(paid.payment.receiptNumber).toMatch(/^SIM-/);
    expect(Number(paid.payment.total)).toBe(Number(paid.bill.amount) + Number(paid.payment.fee));
  });

  it('blocks a second payment of the same bill while the first is in flight', async () => {
    const controlNumber = bill('555');
    const [one, two] = await Promise.all([1, 2].map(async () => (await call('/v1/routing/bills', { controlNumber })).body));
    const results = await Promise.all([one, two].map((s) => call(`/v1/routing/bills/${s.token}/approve`, { source: 'BANK_ACCOUNT' })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('BILL_PAYMENT_IN_PROGRESS');
  });

  it('falls back at the same fee, and fails without charging when no route works', async () => {
    const q = await quote('333');
    const expected = q.options.find((o: any) => o.source === 'BANK_ACCOUNT').fee;
    const used = (await call(`/v1/routing/bills/${q.token}/approve`, { source: 'BANK_ACCOUNT' })).body;
    expect(used.payment).toMatchObject({ usedFallback: true, fee: expected });
    expect((await prisma.routingSimulation.findUnique({ where: { token: q.token } }))!.rail).toBe('TIPS_VIA_NBC');

    const dead = await quote('111');
    const failed = (await call(`/v1/routing/bills/${dead.token}/approve`, { source: 'BANK_ACCOUNT' })).body;
    expect(failed.status).toBe('FAILED');
    expect(failed.payment.failureReason).toContain('Nothing was charged');
  });

  it('refuses expired prices, unavailable sources and unknown bills', async () => {
    const q = await quote('112');
    expect((await call(`/v1/routing/bills/${q.token}/approve`, { source: 'HALOPESA' })).body.error.code).toBe('SOURCE_UNAVAILABLE');
    await prisma.routingSimulation.update({ where: { token: q.token }, data: { quoteExpiresAt: new Date(0) } });
    expect((await call(`/v1/routing/bills/${q.token}/approve`, { source: 'MPESA' })).body.error.code).toBe('QUOTE_EXPIRED');
    expect((await call('/v1/routing/bills', { controlNumber: '123456789012' })).status).toBe(404);
    expect((await call('/v1/routing/bills', { controlNumber: bill('999') })).status).toBe(422);
  });

  it('lets only the controller enter prices, applies them, audits them and switches off expired ones', async () => {
    const [controller, finance, support] = [await staff('SUPER_ADMIN'), await staff('FINANCE'), await staff('SUPPORT')];
    expect((await call('/admin/v1/routing', undefined, support)).status).toBe(403);
    const plan = await call('/admin/v1/routing?book=PUBLISHED', undefined, finance);
    const cell = plan.body.rows.find((r: any) => r.amount === '10000000').cells.find((c: any) => c.source === 'MPESA');
    expect(plan.status).toBe(200);
    expect(BigInt(cell.leftAtTarget)).toBeLessThan(0n);

    // CONTRACTED has no built-in prices, so this leg is only ever what tests enter here.
    const price = { book: 'CONTRACTED', component: 'COLLECTION', code: 'HALOPESA', bands: [{ upTo: '10000000', fee: '12300' }], note: 'Test contract' };
    expect((await call('/admin/v1/routing/tariffs', price, finance)).status).toBe(403);
    expect((await call('/admin/v1/routing/tariffs', { ...price, code: 'NBC_DIRECT' }, controller)).status).toBe(400);
    const made = await call('/admin/v1/routing/tariffs', price, controller);
    expect(made.status).toBe(201);
    const halo = async () => (await call('/admin/v1/routing?book=CONTRACTED', undefined, finance)).body.schedules.find((s: any) => s.component === 'COLLECTION' && s.code === 'HALOPESA');
    expect(await halo()).toMatchObject({ origin: 'ENTERED', expired: false, bands: [{ upTo: '10000000', fee: '12300' }] });
    expect(await prisma.auditLog.count({ where: { action: 'ROUTE_TARIFF_CREATED', entityId: made.body.id } })).toBe(1);

    await prisma.routeTariff.update({ where: { id: made.body.id }, data: { effectiveTo: new Date(0) } });
    expect(await halo()).toMatchObject({ expired: true });
    await prisma.routeTariff.delete({ where: { id: made.body.id } }); // keep the shared book empty
  });
});
