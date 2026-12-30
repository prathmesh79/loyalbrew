import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { outbox } from '../src/integrations/index.js';
import { AuditLog, BillOtp, Membership, StampTransaction, User, syncIndexes } from '../src/models/index.js';
import { hashPassword } from '../src/services/auth.js';
import { calculate } from '../src/services/orders.js';
import { ensurePlatformDefaults } from '../src/services/platform.js';

type Agent = ReturnType<typeof request.agent>;
let replSet: MongoMemoryReplSet;
const app = createApp();
const agent = () => request.agent(app);

beforeAll(async () => {
  replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replSet.getUri());
  await syncIndexes();
  await ensurePlatformDefaults();
});
afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

async function registerOwner(email: string, cafeName: string) {
  const a = agent();
  const res = await a.post('/api/auth/register').send({ name: 'Owner', email, password: 'password123', cafeName, phone: '9876543210', city: 'Nagpur' });
  expect(res.status).toBe(201);
  return { a, user: res.body.user };
}

async function customer(phone: string) {
  const a = agent();
  expect((await a.post('/api/auth/otp/request').send({ phone })).status).toBe(200);
  const code = outbox.at(-1)!.body;
  const res = await a.post('/api/auth/otp/verify').send({ phone, code, name: 'Asha' });
  expect(res.status).toBe(200);
  return { a, id: res.body.user.id as string };
}

let owner: Agent;
let other: Agent;
let slug: string;
let productId: string;
let categoryId: string;
let tableId: string;
let table2: string;

async function paidBill(qty = 1) {
  const created = await owner.post('/api/cafe/orders').send({ type: 'counter', items: [{ productId, qty }] });
  expect(created.status).toBe(201);
  const { _id, total } = created.body.order;
  expect((await owner.post(`/api/cafe/orders/${_id}/pay`).send({ method: 'upi', confirmed: true, expectedTotal: total })).status).toBe(200);
  const receipt = await owner.get(`/api/cafe/orders/${_id}/receipt`);
  return { id: _id as string, orderNo: receipt.body.order.orderNo as number, code: receipt.body.otp.code as string, total: total as number };
}
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('money', () => {
  it('spreads discount and computes exclusive and inclusive tax in paise', () => {
    const exclusive = calculate([{ price: 10000, qty: 1, taxBps: 500 }, { price: 3333, qty: 1, taxBps: 500 }], 'flat', 1000, false);
    expect(exclusive.discount).toBe(1000);
    expect(exclusive.items.reduce((a, i) => a + i.discount, 0)).toBe(1000);
    expect(exclusive.total).toBe(exclusive.subtotal - exclusive.discount + exclusive.tax);
    const inclusive = calculate([{ price: 10500, qty: 1, taxBps: 500 }], 'none', 0, true);
    expect([inclusive.total, inclusive.tax]).toEqual([10500, 500]);
  });
});

describe('1-2 owner registration and login', () => {
  it('registers, logs in, rejects duplicates and bad passwords', async () => {
    const first = await registerOwner('owner@one.test', 'The Coffee House');
    owner = first.a;
    slug = first.user.cafes[0].slug;
    expect(slug).toBe('the-coffee-house');
    other = (await registerOwner('owner@two.test', 'Second Cafe')).a;

    const dup = await agent().post('/api/auth/register').send({ name: 'X', email: 'owner@one.test', password: 'password123', cafeName: 'Y', phone: '9876543210' });
    expect(dup.status).toBe(409);
    expect((await agent().post('/api/auth/login').send({ email: 'owner@one.test', password: 'nope' })).status).toBe(401);
    const login = await agent().post('/api/auth/login').send({ email: 'owner@one.test', password: 'password123' });
    expect(login.status).toBe(200);
    expect(login.headers['set-cookie']!.toString()).toContain('HttpOnly');
    expect((await User.findOne({ email: 'owner@one.test' }).select('+passwordHash'))!.passwordHash).not.toContain('password123');
  });

  it('rotates refresh tokens, revokes on logout and resets passwords', async () => {
    const a = agent();
    const login = await a.post('/api/auth/login').send({ email: 'owner@two.test', password: 'password123' });
    const oldCookies = login.headers['set-cookie'] as unknown as string[];
    expect((await a.post('/api/auth/refresh').send({})).status).toBe(200);
    expect((await a.post('/api/auth/logout').send({})).status).toBe(200);
    expect((await agent().get('/api/auth/me').set('Cookie', oldCookies)).status).toBe(401);

    await agent().post('/api/auth/forgot-password').send({ email: 'owner@two.test' });
    const token = outbox.at(-1)!.body.split('token=')[1]!;
    expect((await agent().post('/api/auth/reset-password').send({ token, password: 'newpassword1' })).status).toBe(200);
    expect((await agent().post('/api/auth/reset-password').send({ token, password: 'newpassword2' })).status).toBe(400);
    expect((await other.get('/api/cafe/profile')).status).toBe(401);
    other = agent();
    expect((await other.post('/api/auth/login').send({ email: 'owner@two.test', password: 'newpassword1' })).status).toBe(200);
  });
});

describe('4-5 product and table CRUD', () => {
  it('creates, updates and deletes catalogue records', async () => {
    categoryId = (await owner.post('/api/cafe/categories').send({ name: 'Coffee' })).body.category._id;
    const created = await owner.post('/api/cafe/products').send({ categoryId, name: 'Cappuccino', price: 18000, taxBps: 500 });
    expect(created.status).toBe(201);
    productId = created.body.product._id;
    expect((await owner.patch(`/api/cafe/products/${productId}`).send({ price: 20000 })).body.product.price).toBe(20000);
    const temp = (await owner.post('/api/cafe/products').send({ categoryId, name: 'Temp', price: 100, trackStock: true, stock: 2 })).body.product._id;
    expect((await owner.post(`/api/cafe/products/${temp}/stock`).send({ delta: -5, reason: 'count' })).status).toBe(409);
    expect((await owner.post(`/api/cafe/products/${temp}/stock`).send({ delta: 3, reason: 'delivery' })).body.product.stock).toBe(5);
    expect((await owner.delete(`/api/cafe/categories/${categoryId}`)).status).toBe(409);
    expect((await owner.delete(`/api/cafe/products/${temp}`)).status).toBe(200);
    expect((await owner.get('/api/cafe/products')).body.products).toHaveLength(1);
    expect((await owner.post('/api/cafe/products').send({ categoryId, name: 'Bad', price: -1 })).status).toBe(400);

    tableId = (await owner.post('/api/cafe/tables').send({ name: 'T1', capacity: 4 })).body.table._id;
    table2 = (await owner.post('/api/cafe/tables').send({ name: 'T2', capacity: 2 })).body.table._id;
    expect((await owner.post('/api/cafe/tables').send({ name: 'T1', capacity: 2 })).status).toBe(409);
    expect((await owner.patch(`/api/cafe/tables/${table2}`).send({ name: 'T2', capacity: 6 })).body.table.capacity).toBe(6);
    const temp3 = (await owner.post('/api/cafe/tables').send({ name: 'T3', capacity: 2 })).body.table._id;
    expect((await owner.delete(`/api/cafe/tables/${temp3}`)).status).toBe(200);
    expect((await owner.get('/api/cafe/tables')).body.tables).toHaveLength(2);
  });
});

describe('6-8 billing and payment', () => {
  it('bills at the counter with server prices and pays exactly once', async () => {
    const created = await owner.post('/api/cafe/orders').send({ type: 'counter', items: [{ productId, qty: 2, price: 1 }], discountType: 'percent', discountValue: 10 });
    const order = created.body.order;
    expect([order.subtotal, order.discount, order.tax, order.total]).toEqual([40000, 4000, 1800, 37800]);
    const url = `/api/cafe/orders/${order._id}/pay`;
    expect((await owner.post(url).send({ method: 'cash', expectedTotal: 37800 })).status).toBe(400);
    expect((await owner.post(url).send({ method: 'cash', confirmed: true, expectedTotal: 1 })).status).toBe(409);
    const results = await Promise.all([1, 2].map(() => owner.post(url).send({ method: 'cash', confirmed: true, expectedTotal: 37800 })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('runs a table tab: open, block a second tab, edit, transfer, settle', async () => {
    const body = { type: 'dine_in', tableId, items: [{ productId, qty: 1 }] };
    const order = (await owner.post('/api/cafe/orders').send(body)).body.order;
    expect((await owner.post('/api/cafe/orders').send(body)).status).toBe(409);
    expect((await owner.get('/api/cafe/tables')).body.tables[0].status).toBe('occupied');
    const edited = await owner.put(`/api/cafe/orders/${order._id}`).send({ ...body, items: [{ productId, qty: 3 }] });
    expect(edited.body.order.total).toBe(63000);
    expect((await owner.post(`/api/cafe/orders/${order._id}/transfer`).send({ tableId: table2 })).body.order.tableName).toBe('T2');
    expect((await owner.post(`/api/cafe/orders/${order._id}/pay`).send({ method: 'card', confirmed: true, expectedTotal: 63000 })).status).toBe(200);
    const tables = (await owner.get('/api/cafe/tables')).body.tables;
    expect(tables.every((t: { status: string }) => t.status === 'available')).toBe(true);
    expect((await owner.put(`/api/cafe/orders/${order._id}`).send(body)).status).toBe(409);
  });
});

describe('9-12 bill OTP and stamps', () => {
  it('generates a hashed code that reprints identically', async () => {
    const bill = await paidBill();
    expect(bill.code).toMatch(/^\d{6}$/);
    const stored = await BillOtp.findOne({ orderId: bill.id });
    expect(JSON.stringify(stored)).not.toContain(`"${bill.code}"`);
    expect((await owner.get(`/api/cafe/orders/${bill.id}/receipt`)).body.otp.code).toBe(bill.code);
    const hours = (stored!.expiresAt.getTime() - Date.now()) / 3600_000;
    expect(Math.round(hours)).toBe(24);
  });

  it('prints the code before payment but honours it only after payment', async () => {
    const order = (await owner.post('/api/cafe/orders').send({ type: 'counter', items: [{ productId, qty: 1 }] })).body.order;
    const unpaid = (await owner.get(`/api/cafe/orders/${order._id}/receipt`)).body;
    expect(unpaid.otp.status).toBe('pending');
    const a = await customer('9123456799');
    const claim = () => a.a.post(`/api/loyalty/${slug}/claim`).send({ billNo: order.orderNo, code: unpaid.otp.code });
    expect((await claim()).body.error.code).toBe('NOT_PAID');
    await owner.post(`/api/cafe/orders/${order._id}/pay`).send({ method: 'cash', confirmed: true, expectedTotal: order.total });
    expect((await owner.get(`/api/cafe/orders/${order._id}/receipt`)).body.otp.code).toBe(unpaid.otp.code);
    expect((await claim()).status).toBe(200);
  });

  it('validates, awards one stamp and blocks duplicate and parallel claims', async () => {
    const bill = await paidBill();
    const a = await customer('9123456780');
    const claim = (code: string) => a.a.post(`/api/loyalty/${slug}/claim`).send({ billNo: bill.orderNo, code });
    expect((await claim(wrong(bill.code))).status).toBe(400);
    const results = await Promise.all([claim(bill.code), claim(bill.code), claim(bill.code)]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await a.a.get(`/api/loyalty/${slug}`)).body.balance).toBe(1);
    expect((await claim(bill.code)).body.error.code).toBe('ALREADY_CLAIMED');
    expect(await StampTransaction.countDocuments({ orderId: bill.id, type: 'earn' })).toBe(1);
  });

  it('locks after five wrong codes and rejects expired or refunded bills', async () => {
    const a = await customer('9123456781');
    const locked = await paidBill();
    const claim = (billNo: number, code: string) => a.a.post(`/api/loyalty/${slug}/claim`).send({ billNo, code });
    for (let i = 0; i < 5; i++) expect((await claim(locked.orderNo, wrong(locked.code))).status).toBe(400);
    expect((await claim(locked.orderNo, locked.code)).status).toBe(429);

    const expired = await paidBill();
    await BillOtp.updateOne({ orderId: expired.id }, { expiresAt: new Date(Date.now() - 1000) });
    expect((await claim(expired.orderNo, expired.code)).status).toBe(410);

    const refunded = await paidBill();
    expect((await owner.post(`/api/cafe/orders/${refunded.id}/refund`).send({ reason: 'wrong order' })).status).toBe(200);
    expect((await claim(refunded.orderNo, refunded.code)).status).toBe(409);
  });

  it('reverses the stamp when a claimed bill is refunded', async () => {
    const a = await customer('9123456782');
    const bill = await paidBill();
    await a.a.post(`/api/loyalty/${slug}/claim`).send({ billNo: bill.orderNo, code: bill.code });
    await owner.post(`/api/cafe/orders/${bill.id}/refund`).send({ reason: 'returned' });
    expect((await a.a.get(`/api/loyalty/${slug}`)).body.balance).toBe(0);
  });
});

describe('3 staff permissions', () => {
  it('invites staff, limits access and deactivates immediately', async () => {
    const invited = await owner.post('/api/cafe/staff').send({ name: 'Ravi', email: 'ravi@one.test' });
    expect(invited.status).toBe(201);
    const token = invited.body.inviteLink.split('token=')[1];
    const staff = agent();
    expect((await staff.post('/api/auth/accept-invite').send({ token, password: 'staffpass1' })).status).toBe(200);
    expect((await staff.get('/api/cafe/products')).status).toBe(200);
    for (const path of ['/api/cafe/dashboard', '/api/cafe/staff', '/api/cafe/subscription', '/api/cafe/customers']) {
      expect((await staff.get(path)).status).toBe(403);
    }
    expect((await staff.patch('/api/cafe/profile').send({ name: 'Hacked' })).status).toBe(403);
    const discounted = await staff.post('/api/cafe/orders').send({ type: 'counter', items: [{ productId, qty: 1 }], discountType: 'flat', discountValue: 100 });
    expect(discounted.status).toBe(403);
    const memberId = (await owner.get('/api/cafe/staff')).body.staff[0]._id;
    await owner.patch(`/api/cafe/staff/${memberId}`).send({ active: false });
    expect((await staff.get('/api/cafe/products')).status).toBe(401);
  });
});

describe('kitchen display', () => {
  async function join(name: string, email: string, permissions: string[]) {
    const invited = await owner.post('/api/cafe/staff').send({ name, email, permissions });
    const a = agent();
    await a.post('/api/auth/accept-invite').send({ token: invited.body.inviteLink.split('token=')[1], password: 'staffpass1' });
    return a;
  }

  it('sends only new items, and tells only the waiter who sent them', async () => {
    const waiter = await join('Meena', 'meena@one.test', ['pos']);
    const chef = await join('Chef', 'chef@one.test', ['kitchen']);
    const items = (qty: number) => ({ type: 'dine_in', tableId, items: [{ productId, qty }] });
    const order = (await waiter.post('/api/cafe/orders').send(items(2))).body.order;
    const send = () => waiter.post(`/api/cafe/orders/${order._id}/kitchen`);
    const first = await send();
    expect(first.body.ticket.items[0].qty).toBe(2);
    expect((await send()).body.error.code).toBe('NOTHING_NEW');

    await waiter.put(`/api/cafe/orders/${order._id}`).send(items(3));
    const second = await send();
    expect(second.body.ticket.items[0].qty).toBe(1);
    await waiter.put(`/api/cafe/orders/${order._id}`).send(items(2)); // the extra one is withdrawn
    const board = (await chef.get('/api/cafe/kitchen/tickets')).body.tickets;
    expect(board).toHaveLength(1);
    expect(board[0].waiterName).toBe('Meena');

    expect((await waiter.get('/api/cafe/kitchen/tickets')).status).toBe(403);
    expect((await chef.post(`/api/cafe/orders/${order._id}/kitchen`)).status).toBe(403);
    expect((await other.post(`/api/cafe/kitchen/tickets/${board[0]._id}/ready`)).status).toBe(409);
    expect((await chef.post(`/api/cafe/kitchen/tickets/${board[0]._id}/ready`)).status).toBe(200);
    expect((await waiter.get('/api/cafe/kitchen/ready')).body.tickets).toHaveLength(1);
    expect((await owner.get('/api/cafe/kitchen/ready')).body.tickets).toHaveLength(0);
    expect((await waiter.post(`/api/cafe/kitchen/tickets/${board[0]._id}/served`)).status).toBe(200);
    expect((await waiter.get('/api/cafe/kitchen/ready')).body.tickets).toHaveLength(0);
    await owner.post(`/api/cafe/orders/${order._id}/cancel`).send({ reason: 'test' });
  });
});

describe('13-14 reward unlock and redemption', () => {
  it('unlocks at the threshold and redeems exactly once', async () => {
    expect((await owner.patch('/api/cafe/program').send({ cardSize: 3 })).status).toBe(200);
    const reward = (await owner.post('/api/cafe/rewards').send({ title: 'Free coffee', requiredStamps: 3 })).body.reward;
    const a = await customer('9123456783');
    const tokenUrl = `/api/loyalty/${slug}/rewards/${reward._id}/token`;
    expect((await a.a.post(tokenUrl).send({})).status).toBe(409);
    let last;
    for (let i = 0; i < 3; i++) {
      const bill = await paidBill();
      last = await a.a.post(`/api/loyalty/${slug}/claim`).send({ billNo: bill.orderNo, code: bill.code });
    }
    expect(last!.body.unlocked[0].title).toBe('Free coffee');
    const { token, expiresAt } = (await a.a.post(tokenUrl).send({})).body;
    expect(Math.round((Date.parse(expiresAt) - Date.now()) / 86_400_000)).toBe(30);
    expect((await a.a.post(tokenUrl).send({})).body.token).toBe(token); // same code on every visit
    expect((await other.post('/api/cafe/redemptions/lookup').send({ token })).status).toBe(404);
    expect((await owner.post('/api/cafe/redemptions/lookup').send({ token })).body.eligible).toBe(true);
    const results = await Promise.all([1, 2].map(() => owner.post('/api/cafe/redemptions/confirm').send({ token })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await Membership.findOne({ customerId: a.id }))!.balance).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'reward.redeemed' })).toBe(1);
  });
});

describe('15 tenant isolation', () => {
  it('never exposes or mutates another cafe', async () => {
    const orderId = (await owner.get('/api/cafe/orders')).body.orders[0]._id;
    const cafeId = (await owner.get('/api/cafe/profile')).body.cafe._id;
    expect((await other.get('/api/cafe/products').set('X-Cafe-Id', cafeId)).status).toBe(403);
    expect((await other.get('/api/cafe/products')).body.products).toHaveLength(0);
    expect((await other.get(`/api/cafe/orders/${orderId}`)).status).toBe(404);
    expect((await other.get(`/api/cafe/orders/${orderId}/receipt`)).status).toBe(404);
    expect((await other.patch(`/api/cafe/products/${productId}`).send({ price: 1 })).status).toBe(404);
    expect((await other.post('/api/cafe/orders').send({ type: 'counter', items: [{ productId, qty: 1 }] })).status).toBe(400);
    expect((await other.delete(`/api/cafe/tables/${tableId}`)).status).toBe(409);
    const a = await customer('9123456784');
    expect((await a.a.get('/api/loyalty/second-cafe')).body.balance).toBe(0);
    expect((await a.a.get('/api/cafe/products')).status).toBe(401);
  });

  it('produces reports from stored orders', async () => {
    const d = (await owner.get('/api/cafe/dashboard')).body;
    expect(d.totals.orders).toBeGreaterThan(5);
    expect(d.totals.revenue).toBe(d.payments.reduce((s: number, p: { revenue: number }) => s + p.revenue, 0));
    expect((await owner.get('/api/cafe/reports/export.csv')).text).toContain('Cappuccino');
  });
});

describe('16 super admin authorisation and subscriptions', () => {
  it('admits only the super admin and never fakes payment', async () => {
    await User.create({ role: 'SUPER_ADMIN', name: 'Admin', email: 'admin@lb.test', passwordHash: await hashPassword('adminpassword') });
    expect((await owner.get('/api/admin/stats')).status).toBe(403);
    expect((await agent().get('/api/admin/stats')).status).toBe(401);
    const admin = agent();
    await admin.post('/api/auth/login').send({ email: 'admin@lb.test', password: 'adminpassword' });
    expect((await admin.get('/api/admin/stats')).body.cafes).toBe(2);
    expect((await admin.get('/api/cafe/products')).status).toBe(403);

    const checkout = await owner.post('/api/cafe/subscription/checkout').send({ planKey: 'GROWTH' });
    expect(checkout.body.invoice.status).toBe('pending');
    expect((await owner.get('/api/cafe/subscription')).body.plan.key).toBe('STARTER');
    const markUrl = `/api/admin/invoices/${checkout.body.invoice._id}/mark-paid`;
    expect((await admin.post(markUrl).send({ reference: 'UPI-123' })).status).toBe(200);
    expect((await admin.post(markUrl).send({ reference: 'UPI-123' })).status).toBe(409);
    expect((await owner.get('/api/cafe/subscription')).body.plan.key).toBe('GROWTH');

    const cafeId = (await owner.get('/api/cafe/profile')).body.cafe._id;
    await admin.patch(`/api/admin/cafes/${cafeId}`).send({ status: 'suspended' });
    expect((await owner.get('/api/cafe/profile')).status).toBe(403);
    expect((await agent().get(`/api/public/cafes/${slug}`)).status).toBe(403);
    await admin.patch(`/api/admin/cafes/${cafeId}`).send({ status: 'active' });
    expect((await owner.get('/api/cafe/profile')).status).toBe(200);
  });
});
