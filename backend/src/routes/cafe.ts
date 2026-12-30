/** Everything a cafe owner or staff member does. All queries are scoped by req.cafe._id. */
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../config/env.js';
import {
  createRazorpayOrder, mailConfigured, razorpayConfigured, sendMail, storeImage, verifyRazorpaySignature,
} from '../integrations/index.js';
import {
  audit, authenticate, can, limiter, loadCafe, ownerOnly, requirePermission, requireRole,
} from '../middleware/index.js';
import {
  AuditLog, CafeMember, Category, DEFAULT_STAFF_PERMISSIONS, Invoice, LoyaltyProgram, Membership, Order, PERMISSIONS, Plan,
  Product, QrStand, Redemption, Reward, Session, StampTransaction, StockMovement, Subscription, Table, User,
} from '../models/index.js';
import { confirmRedemption, lookupRedemption } from '../services/loyalty.js';
import {
  cancelOrder, createOrder, findOrder, payOrder, receipt, refundOrder, transferOrder, updateOrder,
} from '../services/orders.js';
import { kitchenBoard, markReady, markServed, readyFor, sendToKitchen } from '../services/kitchen.js';
import { assertWithinLimit, markInvoicePaid, subscriptionState, usage } from '../services/platform.js';
import { dashboard, report, toCsv } from '../services/reports.js';
import {
  type Id, AppError, DAY, dateRange, escapeRegex, idParam, isDuplicate, maskPhone, notFound, parse, randomCode, randomToken,
  sha256, zEmail, zId, zImageUrl, zPaise, zPhone, zText,
} from '../utils/core.js';

export const cafeRouter = Router();
cafeRouter.use(authenticate('business'), requireRole('CAFE_OWNER', 'CAFE_STAFF'), loadCafe);

const text = (max: number) => z.string().trim().max(max);

/* ---------- cafe profile ---------- */
cafeRouter.get('/profile', (req, res) => res.json({ cafe: req.cafe }));

cafeRouter.patch('/profile', ownerOnly, async (req, res) => {
  const body = parse(
    z.object({
      name: zText(80), phone: z.union([zPhone, z.literal('')]), address: text(250), city: zText(60),
      gstin: z.string().trim().toUpperCase().regex(/^$|^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]{3}$/, 'Enter a valid 15-character GSTIN'),
      logoUrl: zImageUrl, coverUrl: zImageUrl, about: text(600), hours: text(120),
      settings: z.object({
        pricesIncludeTax: z.boolean(), receiptWidth: z.union([z.literal(58), z.literal(80)]),
        receiptFooter: text(160), defaultTaxBps: z.number().int().min(0).max(4000),
      }).partial(),
    }).partial(),
    req.body,
  );
  const { settings: patch, ...rest } = body;
  req.cafe!.set(rest);
  for (const [k, v] of Object.entries(patch ?? {})) req.cafe!.set(`settings.${k}`, v);
  await req.cafe!.save();
  await audit(req, 'cafe.settings_updated', { meta: { fields: Object.keys(body) } });
  res.json({ cafe: req.cafe });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
cafeRouter.post('/uploads', requirePermission('products.manage'), limiter(60, 15), upload.single('image'), async (req, res) => {
  if (!req.file) throw new AppError(400, 'BAD_UPLOAD', 'Choose an image to upload');
  res.status(201).json({ url: await storeImage(req.cafe!.id, req.file.buffer) });
});

/* ---------- categories ---------- */
const categoryBody = z.object({
  name: zText(60), description: text(200).default(''), sortOrder: z.number().int().min(0).max(1000).default(0), active: z.boolean().default(true),
});

cafeRouter.get('/categories', async (req, res) => {
  res.json({ categories: await Category.find({ cafeId: req.cafe!._id }).sort({ sortOrder: 1, name: 1 }) });
});
cafeRouter.post('/categories', requirePermission('products.manage'), async (req, res) => {
  res.status(201).json({ category: await Category.create({ ...parse(categoryBody, req.body), cafeId: req.cafe!._id }) });
});
cafeRouter.patch('/categories/:id', requirePermission('products.manage'), async (req, res) => {
  const category = await Category.findOneAndUpdate(
    { _id: idParam(req), cafeId: req.cafe!._id }, parse(categoryBody, req.body), { returnDocument: 'after', runValidators: true },
  );
  if (!category) throw notFound('Category');
  res.json({ category });
});
cafeRouter.delete('/categories/:id', requirePermission('products.manage'), async (req, res) => {
  const categoryId = idParam(req);
  if (await Product.exists({ cafeId: req.cafe!._id, categoryId, active: true })) {
    throw new AppError(409, 'IN_USE', 'Move or deactivate the products in this category first');
  }
  const done = await Category.deleteOne({ _id: categoryId, cafeId: req.cafe!._id });
  if (!done.deletedCount) throw notFound('Category');
  res.json({ ok: true });
});

/* ---------- products and stock ---------- */
const productFields = z.object({
  categoryId: zId, name: zText(80), description: text(300), imageUrl: zImageUrl, price: zPaise,
  taxBps: z.number().int().min(0).max(4000), available: z.boolean(), active: z.boolean(),
  trackStock: z.boolean(), lowStockAt: z.number().int().min(0).max(100000),
});
const productCreate = productFields
  .partial({ description: true, imageUrl: true, taxBps: true, available: true, active: true, trackStock: true, lowStockAt: true })
  .extend({ stock: z.number().int().min(0).max(100000).optional() });

async function ownCategory(cafeId: Id, categoryId: string) {
  if (!(await Category.exists({ _id: categoryId, cafeId }))) throw new AppError(400, 'BAD_CATEGORY', 'Choose a valid category');
}

cafeRouter.get('/products', async (req, res) => {
  res.json({ products: await Product.find({ cafeId: req.cafe!._id }).sort({ name: 1 }) });
});
cafeRouter.post('/products', requirePermission('products.manage'), async (req, res) => {
  const body = parse(productCreate, req.body);
  await ownCategory(req.cafe!._id, body.categoryId);
  if (body.active !== false) await assertWithinLimit(req.cafe!._id, 'products');
  const product = await Product.create({ taxBps: req.cafe!.settings!.defaultTaxBps, ...body, cafeId: req.cafe!._id });
  await audit(req, 'product.created', { target: product.name });
  res.status(201).json({ product });
});
cafeRouter.patch('/products/:id', requirePermission('products.manage'), async (req, res) => {
  const body = parse(productFields.partial(), req.body);
  if (body.categoryId) await ownCategory(req.cafe!._id, body.categoryId);
  const product = await Product.findOne({ _id: idParam(req), cafeId: req.cafe!._id });
  if (!product) throw notFound('Product');
  if (body.active && !product.active) await assertWithinLimit(req.cafe!._id, 'products');
  const oldPrice = product.price;
  product.set(body);
  await product.save();
  await audit(req, 'product.updated', { target: product.name, meta: oldPrice !== product.price ? { from: oldPrice, to: product.price } : undefined });
  res.json({ product });
});
/* Products referenced by past orders are deactivated, never erased. */
cafeRouter.delete('/products/:id', requirePermission('products.manage'), async (req, res) => {
  const productId = idParam(req);
  const product = await Product.findOne({ _id: productId, cafeId: req.cafe!._id });
  if (!product) throw notFound('Product');
  const used = await Order.exists({ cafeId: req.cafe!._id, 'items.productId': productId });
  if (used) {
    product.set({ active: false, available: false });
    await product.save();
  } else await product.deleteOne();
  await audit(req, used ? 'product.deactivated' : 'product.deleted', { target: product.name });
  res.json({ ok: true, deactivated: Boolean(used) });
});
cafeRouter.post('/products/:id/stock', requirePermission('products.manage'), async (req, res) => {
  const body = parse(z.object({ delta: z.number().int().min(-100000).max(100000).refine((n) => n !== 0, 'Enter a non-zero quantity'), reason: zText(120) }), req.body);
  const product = await Product.findOneAndUpdate(
    { _id: idParam(req), cafeId: req.cafe!._id, trackStock: true, ...(body.delta < 0 ? { stock: { $gte: -body.delta } } : {}) },
    { $inc: { stock: body.delta } },
    { returnDocument: 'after' },
  );
  if (!product) throw new AppError(409, 'STOCK', 'Stock cannot go below zero, and tracking must be on');
  await StockMovement.create({ cafeId: req.cafe!._id, productId: product._id, delta: body.delta, reason: body.reason, actorId: req.user!.id });
  res.json({ product });
});
cafeRouter.get('/products/:id/stock', requirePermission('products.manage'), async (req, res) => {
  res.json({ movements: await StockMovement.find({ cafeId: req.cafe!._id, productId: idParam(req) }).sort({ createdAt: -1 }).limit(50) });
});

/* ---------- tables ---------- */
const tableBody = z.object({ name: zText(30), capacity: z.number().int().min(1).max(50) });

cafeRouter.get('/tables', async (req, res) => {
  const tables = await Table.find({ cafeId: req.cafe!._id, archived: false }).sort({ name: 1 }).collation({ locale: 'en', numericOrdering: true });
  const orders = await Order.find({ cafeId: req.cafe!._id, _id: { $in: tables.map((t) => t.currentOrderId).filter(Boolean) } });
  res.json({
    tables: tables.map((t) => {
      const order = orders.find((o) => o.id === String(t.currentOrderId));
      return {
        _id: t.id, name: t.name, capacity: t.capacity, status: order ? 'occupied' : 'available',
        order: order ? { _id: order.id, orderNo: order.orderNo, total: order.total, items: order.items.reduce((a, i) => a + i.qty, 0), since: order.createdAt } : null,
      };
    }),
  });
});
cafeRouter.post('/tables', ownerOnly, async (req, res) => {
  const body = parse(tableBody, req.body);
  await assertWithinLimit(req.cafe!._id, 'tables');
  res.status(201).json({ table: await Table.create({ ...body, cafeId: req.cafe!._id }) });
});
cafeRouter.patch('/tables/:id', ownerOnly, async (req, res) => {
  const table = await Table.findOneAndUpdate(
    { _id: idParam(req), cafeId: req.cafe!._id, archived: false }, parse(tableBody, req.body), { returnDocument: 'after', runValidators: true },
  );
  if (!table) throw notFound('Table');
  res.json({ table });
});
cafeRouter.delete('/tables/:id', ownerOnly, async (req, res) => {
  const done = await Table.updateOne({ _id: idParam(req), cafeId: req.cafe!._id, currentOrderId: null }, { archived: true });
  if (!done.modifiedCount) throw new AppError(409, 'TABLE_BUSY', 'Settle or cancel the open order first');
  res.json({ ok: true });
});

/* ---------- orders and billing ---------- */
const orderBody = z.object({
  type: z.enum(['counter', 'dine_in']),
  tableId: zId.nullish(),
  items: z.array(z.object({ productId: zId, qty: z.number().int().min(1).max(200) })).min(1, 'Add at least one item').max(100),
  discountType: z.enum(['none', 'percent', 'flat']).default('none'),
  discountValue: z.number().min(0).max(100_000_000).default(0),
  note: text(200).optional(),
});

cafeRouter.get('/orders', requirePermission('orders.view', 'pos'), async (req, res) => {
  const q = parse(
    z.object({
      status: z.enum(['open', 'paid', 'cancelled', 'refunded']).optional(),
      search: z.string().regex(/^\d{1,9}$/).optional().or(z.literal('')),
      page: z.coerce.number().int().min(1).default(1),
      from: z.string().optional(), to: z.string().optional(),
    }),
    req.query,
  );
  const filter: Record<string, unknown> = { cafeId: req.cafe!._id };
  if (q.status) filter.status = q.status;
  if (q.search) filter.orderNo = Number(q.search);
  if (q.from || q.to) {
    const r = dateRange({ from: q.from, to: q.to });
    filter.createdAt = { $gte: r.start, $lt: r.end };
  }
  // Staff without order history access only see open orders needed for billing.
  if (!can(req, 'orders.view')) filter.status = 'open';
  const [orders, total] = await Promise.all([
    Order.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * 25).limit(25),
    Order.countDocuments(filter),
  ]);
  res.json({ orders, total, pages: Math.max(1, Math.ceil(total / 25)) });
});

function checkDiscount(req: Parameters<typeof can>[0], type: string, value: number) {
  if (type !== 'none' && value > 0 && !can(req, 'discounts')) throw new AppError(403, 'FORBIDDEN', 'You are not allowed to apply discounts');
}

cafeRouter.post('/orders', requirePermission('pos'), async (req, res) => {
  const body = parse(orderBody, req.body);
  checkDiscount(req, body.discountType, body.discountValue);
  res.status(201).json({ order: await createOrder(req.cafe!, req.user!.id, body) });
});
cafeRouter.get('/orders/:id', requirePermission('orders.view', 'pos'), async (req, res) => {
  res.json({ order: await findOrder(req.cafe!._id, idParam(req)) });
});
cafeRouter.put('/orders/:id', requirePermission('pos'), async (req, res) => {
  const body = parse(orderBody, req.body);
  const current = await findOrder(req.cafe!._id, idParam(req));
  if (body.discountType !== current.discountType || body.discountValue !== current.discountValue) {
    checkDiscount(req, body.discountType, Math.max(body.discountValue, current.discountValue));
  }
  res.json({ order: await updateOrder(req.cafe!, current.id, body) });
});
cafeRouter.post('/orders/:id/pay', requirePermission('pos'), async (req, res) => {
  const body = parse(
    z.object({
      method: z.enum(['cash', 'upi', 'card']),
      confirmed: z.literal(true, { message: 'Confirm that payment was received' }),
      expectedTotal: zPaise,
      reference: text(60).optional(),
    }),
    req.body,
  );
  const order = await payOrder(req.cafe!, req.user!.id, idParam(req), body);
  await audit(req, 'order.paid', { target: `#${order.orderNo}`, meta: { total: order.total, method: body.method } });
  res.json({ order });
});
const reasonBody = z.object({ reason: zText(200) });
cafeRouter.post('/orders/:id/cancel', requirePermission('orders.cancel'), async (req, res) => {
  const order = await cancelOrder(req.cafe!._id, idParam(req), parse(reasonBody, req.body).reason);
  await audit(req, 'order.cancelled', { target: `#${order.orderNo}`, meta: { reason: order.closedReason } });
  res.json({ order });
});
cafeRouter.post('/orders/:id/refund', requirePermission('orders.refund'), async (req, res) => {
  const order = await refundOrder(req.cafe!._id, req.user!.id, idParam(req), parse(reasonBody, req.body).reason);
  await audit(req, 'order.refunded', { target: `#${order.orderNo}`, meta: { total: order.total, reason: order.closedReason } });
  res.json({ order });
});
cafeRouter.post('/orders/:id/transfer', requirePermission('tables.transfer'), async (req, res) => {
  const { tableId } = parse(z.object({ tableId: zId }), req.body);
  const order = await transferOrder(req.cafe!._id, idParam(req), tableId);
  await audit(req, 'order.transferred', { target: `#${order.orderNo}`, meta: { table: order.tableName } });
  res.json({ order });
});
cafeRouter.get('/orders/:id/receipt', requirePermission('pos', 'orders.view'), async (req, res) => {
  res.json(await receipt(req.cafe!, idParam(req)));
});

/* ---------- kitchen ---------- */
cafeRouter.post('/orders/:id/kitchen', requirePermission('pos'), async (req, res) => {
  res.status(201).json(await sendToKitchen(req.cafe!._id, idParam(req), req.user!));
});
cafeRouter.get('/kitchen/tickets', requirePermission('kitchen'), async (req, res) => {
  res.json({ tickets: await kitchenBoard(req.cafe!._id) });
});
cafeRouter.post('/kitchen/tickets/:id/ready', requirePermission('kitchen'), async (req, res) => {
  res.json({ ticket: await markReady(req.cafe!._id, idParam(req)) });
});
cafeRouter.get('/kitchen/ready', requirePermission('pos'), async (req, res) => {
  res.json({ tickets: await readyFor(req.cafe!._id, req.user!.id) });
});
cafeRouter.post('/kitchen/tickets/:id/served', requirePermission('pos'), async (req, res) => {
  await markServed(req.cafe!._id, idParam(req), req.user!.id, req.member!.role === 'CAFE_OWNER');
  res.json({ ok: true });
});

/* ---------- redemption at the counter ---------- */
const tokenBody = z.object({ token: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{8}$/, 'Enter the 8-character code') });
cafeRouter.post('/redemptions/lookup', requirePermission('redeem'), limiter(40, 10, { byUser: true }), async (req, res) => {
  res.json(await lookupRedemption(req.cafe!._id, parse(tokenBody, req.body).token));
});
cafeRouter.post('/redemptions/confirm', requirePermission('redeem'), limiter(40, 10, { byUser: true }), async (req, res) => {
  const result = await confirmRedemption(req.cafe!._id, req.user!.id, parse(tokenBody, req.body).token);
  await audit(req, 'reward.redeemed', { target: result.title, meta: { redemptionId: result.id, stamps: result.stamps } });
  res.json(result);
});
cafeRouter.get('/redemptions', requirePermission('redeem'), async (req, res) => {
  const rows = await Redemption.find({ cafeId: req.cafe!._id, status: 'redeemed' }).sort({ redeemedAt: -1 }).limit(30)
    .populate<{ customerId: { name?: string; phone?: string } }>('customerId', 'name phone');
  res.json({
    redemptions: rows.map((r) => ({
      id: r.id, title: r.rewardTitle, stamps: r.stamps, redeemedAt: r.redeemedAt,
      customer: r.customerId?.name || maskPhone(r.customerId?.phone),
    })),
  });
});

/* ---------- dashboard, reports, notifications ---------- */
cafeRouter.get('/dashboard', requirePermission('reports.view'), async (req, res) => {
  const range = dateRange(req.query);
  res.json({ ...(await dashboard(req.cafe!._id, range.start, range.end)), from: range.from, to: range.to });
});

const bucketQuery = z.object({ bucket: z.enum(['day', 'week', 'month']).default('day') });
cafeRouter.get('/reports', requirePermission('reports.view'), async (req, res) => {
  const range = dateRange(req.query);
  const { bucket } = parse(bucketQuery, req.query);
  res.json({ ...(await report(req.cafe!._id, range.start, range.end, bucket)), from: range.from, to: range.to, bucket });
});
cafeRouter.get('/reports/export.csv', requirePermission('reports.view'), async (req, res) => {
  const range = dateRange(req.query);
  const { bucket } = parse(bucketQuery, req.query);
  const r = await report(req.cafe!._id, range.start, range.end, bucket);
  const rupees = (p: number) => (p / 100).toFixed(2);
  const csv = toCsv([
    ['LoyalBrew report', req.cafe!.name], ['From', range.from], ['To', range.to], [],
    ['Revenue (INR)', rupees(r.totals.revenue)], ['Orders', r.totals.orders], ['Average order (INR)', rupees(r.totals.averageOrder)],
    ['Tax (INR)', rupees(r.totals.tax)], ['Discounts (INR)', rupees(r.totals.discount)],
    ['Stamps issued', r.totals.stampsIssued], ['Rewards redeemed', r.totals.redemptions], ['Returning customers', r.totals.returningCustomers], [],
    ['Period', 'Orders', 'Revenue (INR)'], ...r.series.map((s) => [s.key, s.orders, rupees(s.revenue)]), [],
    ['Product', 'Quantity', 'Revenue (INR)'], ...r.products.map((p) => [p.name, p.qty, rupees(p.revenue)]), [],
    ['Payment method', 'Orders', 'Revenue (INR)'], ...r.payments.map((p) => [p.key, p.orders, rupees(p.revenue)]),
  ]);
  res.attachment(`loyalbrew-${req.cafe!.slug}-${range.from}-${range.to}.csv`).type('text/csv').send(`\uFEFF${csv}`);
});

cafeRouter.get('/notifications', async (req, res) => {
  const items: { id: string; tone: 'warn' | 'info'; text: string; href: string }[] = [];
  const cafeId = req.cafe!._id;
  if (can(req, 'products.manage')) {
    const low = await Product.find({ cafeId, active: true, trackStock: true, $expr: { $lte: ['$stock', '$lowStockAt'] } }).limit(10);
    for (const p of low) items.push({ id: p.id, tone: 'warn', text: `Low stock: ${p.name} (${p.stock} left)`, href: '/owner/products' });
  }
  if (req.member!.role === 'CAFE_OWNER') {
    const { sub, state } = await subscriptionState(cafeId);
    const days = sub ? Math.ceil((sub.periodEnd.getTime() - Date.now()) / DAY) : 0;
    if (state === 'expired' || state === 'past_due' || state === 'cancelled') {
      items.push({ id: 'sub', tone: 'warn', text: `Subscription ${state.replace('_', ' ')}. Renew to keep billing.`, href: '/owner/subscription' });
    } else if (days <= 5) {
      items.push({ id: 'sub', tone: 'info', text: `${state === 'trial' ? 'Trial' : 'Plan'} ends in ${Math.max(days, 0)} day(s)`, href: '/owner/subscription' });
    }
    if (!(await Product.exists({ cafeId }))) items.push({ id: 'menu', tone: 'info', text: 'Add your first products to start billing', href: '/owner/products' });
    if (!(await Reward.exists({ cafeId }))) items.push({ id: 'reward', tone: 'info', text: 'Create a reward so stamps lead somewhere', href: '/owner/rewards' });
  }
  res.json({ notifications: items });
});

/* ---------- customers ---------- */
cafeRouter.get('/customers', requirePermission('customers.view'), async (req, res) => {
  const q = parse(z.object({ search: text(60).default(''), page: z.coerce.number().int().min(1).default(1) }), req.query);
  const filter: Record<string, unknown> = { cafeId: req.cafe!._id };
  if (q.search) {
    const rx = new RegExp(escapeRegex(q.search), 'i');
    const ids = await Membership.distinct('customerId', { cafeId: req.cafe!._id });
    const matches = await User.find({ _id: { $in: ids }, $or: [{ name: rx }, { phone: rx }] }).select('_id');
    filter.customerId = { $in: matches.map((m) => m._id) };
  }
  const [rows, total] = await Promise.all([
    Membership.find(filter).sort({ lastVisitAt: -1 }).skip((q.page - 1) * 25).limit(25)
      .populate<{ customerId: { _id: unknown; name?: string; phone?: string } }>('customerId', 'name phone'),
    Membership.countDocuments(filter),
  ]);
  const owner = req.member!.role === 'CAFE_OWNER';
  res.json({
    total, pages: Math.max(1, Math.ceil(total / 25)),
    customers: rows.map((m) => ({
      id: String(m.customerId._id), name: m.customerId.name || 'Guest',
      phone: owner ? m.customerId.phone : maskPhone(m.customerId.phone),
      balance: m.balance, lifetime: m.lifetime, visits: m.visits, redeemed: m.redeemed, lastVisitAt: m.lastVisitAt,
    })),
  });
});
cafeRouter.get('/customers/:id/history', requirePermission('customers.view'), async (req, res) => {
  res.json({ history: await StampTransaction.find({ cafeId: req.cafe!._id, customerId: idParam(req) }).sort({ createdAt: -1 }).limit(50) });
});

/* ---------- loyalty program and rewards ---------- */
cafeRouter.get('/program', ownerOnly, async (req, res) => {
  res.json({ program: await LoyaltyProgram.findOne({ cafeId: req.cafe!._id }) });
});
cafeRouter.patch('/program', ownerOnly, async (req, res) => {
  const body = parse(
    z.object({
      active: z.boolean(), cardSize: z.number().int().min(3).max(30), stampsPerBill: z.number().int().min(1).max(5),
      minBill: zPaise, otpHours: z.number().int().min(1).max(168), welcome: text(140),
    }).partial(),
    req.body,
  );
  const program = await LoyaltyProgram.findOneAndUpdate({ cafeId: req.cafe!._id }, body, { returnDocument: 'after', upsert: true, runValidators: true });
  await audit(req, 'loyalty.program_updated', { meta: body });
  res.json({ program });
});

const rewardBody = z.object({
  title: zText(80), description: text(300).default(''), requiredStamps: z.number().int().min(1).max(100),
  imageUrl: zImageUrl.default(''), endsAt: z.coerce.date().nullable().default(null),
  maxPerCustomer: z.number().int().min(0).max(1000).default(0), active: z.boolean().default(true),
});
cafeRouter.get('/rewards', ownerOnly, async (req, res) => {
  res.json({ rewards: await Reward.find({ cafeId: req.cafe!._id }).sort({ requiredStamps: 1 }) });
});
cafeRouter.post('/rewards', ownerOnly, async (req, res) => {
  const reward = await Reward.create({ ...parse(rewardBody, req.body), cafeId: req.cafe!._id });
  await audit(req, 'reward.created', { target: reward.title });
  res.status(201).json({ reward });
});
cafeRouter.patch('/rewards/:id', ownerOnly, async (req, res) => {
  const reward = await Reward.findOneAndUpdate(
    { _id: idParam(req), cafeId: req.cafe!._id }, parse(rewardBody, req.body), { returnDocument: 'after', runValidators: true },
  );
  if (!reward) throw notFound('Reward');
  await audit(req, 'reward.updated', { target: reward.title });
  res.json({ reward });
});
cafeRouter.delete('/rewards/:id', ownerOnly, async (req, res) => {
  const rewardId = idParam(req);
  const reward = await Reward.findOne({ _id: rewardId, cafeId: req.cafe!._id });
  if (!reward) throw notFound('Reward');
  if (await Redemption.exists({ cafeId: req.cafe!._id, rewardId })) {
    reward.active = false;
    await reward.save();
  } else await reward.deleteOne();
  await audit(req, 'reward.removed', { target: reward.title });
  res.json({ ok: true });
});

/* ---------- QR / NFC stands ---------- */
const standBody = z.object({ label: zText(40), kind: z.enum(['qr', 'nfc']).default('qr'), active: z.boolean().default(true) });
const standView = (slug: string, s: InstanceType<typeof QrStand>) => ({
  _id: s.id, code: s.code, label: s.label, kind: s.kind, active: s.active, scans: s.scans, lastScanAt: s.lastScanAt,
  url: `${env.appUrl}/loyalty/${slug}?s=${s.code}`,
});
cafeRouter.get('/qr-stands', ownerOnly, async (req, res) => {
  const stands = await QrStand.find({ cafeId: req.cafe!._id }).sort({ createdAt: 1 });
  res.json({ stands: stands.map((s) => standView(req.cafe!.slug, s)), url: `${env.appUrl}/loyalty/${req.cafe!.slug}` });
});
cafeRouter.post('/qr-stands', ownerOnly, async (req, res) => {
  if ((await QrStand.countDocuments({ cafeId: req.cafe!._id })) >= 200) throw new AppError(409, 'LIMIT', 'Stand limit reached');
  const stand = await QrStand.create({ ...parse(standBody, req.body), cafeId: req.cafe!._id, code: randomCode(8) });
  res.status(201).json({ stand: standView(req.cafe!.slug, stand) });
});
cafeRouter.patch('/qr-stands/:id', ownerOnly, async (req, res) => {
  const stand = await QrStand.findOneAndUpdate({ _id: idParam(req), cafeId: req.cafe!._id }, parse(standBody, req.body), { returnDocument: 'after' });
  if (!stand) throw notFound('Stand');
  res.json({ stand: standView(req.cafe!.slug, stand) });
});
cafeRouter.delete('/qr-stands/:id', ownerOnly, async (req, res) => {
  const done = await QrStand.deleteOne({ _id: idParam(req), cafeId: req.cafe!._id });
  if (!done.deletedCount) throw notFound('Stand');
  res.json({ ok: true });
});

/* ---------- staff ---------- */
const zPermissions = z.array(z.enum(PERMISSIONS)).max(PERMISSIONS.length);

async function sendInvite(email: string, cafeName: string, token: string) {
  const link = `${env.appUrl}/accept-invite?token=${token}`;
  await sendMail(email, `Join ${cafeName} on LoyalBrew`, `Set your password to get started (valid 7 days):\n${link}`)
    .catch((e) => console.error('Invite email failed', e.message));
  return link;
}
const invite = (token: string) => ({ inviteHash: sha256(token), inviteExpires: new Date(Date.now() + 7 * DAY) });

cafeRouter.get('/staff', ownerOnly, async (req, res) => {
  const members = await CafeMember.find({ cafeId: req.cafe!._id, role: 'CAFE_STAFF' })
    .populate<{ userId: { _id: unknown; name: string; email: string; lastLoginAt?: Date } }>('userId', 'name email lastLoginAt');
  res.json({
    staff: members.map((m) => ({
      _id: m.id, userId: String(m.userId._id), name: m.userId.name, email: m.userId.email,
      lastLoginAt: m.userId.lastLoginAt, status: m.status, permissions: m.permissions,
    })),
  });
});
cafeRouter.post('/staff', ownerOnly, limiter(30, 60), async (req, res) => {
  const body = parse(z.object({ name: zText(80), email: zEmail, permissions: zPermissions.default(DEFAULT_STAFF_PERMISSIONS) }), req.body);
  await assertWithinLimit(req.cafe!._id, 'staff');
  let user;
  try {
    user = await User.create({ role: 'CAFE_STAFF', name: body.name, email: body.email });
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'EMAIL_TAKEN', 'That email already has a LoyalBrew account');
    throw e;
  }
  const token = randomToken();
  await CafeMember.create({ cafeId: req.cafe!._id, userId: user._id, role: 'CAFE_STAFF', permissions: body.permissions, status: 'invited', ...invite(token) });
  await audit(req, 'staff.invited', { target: body.email });
  const link = await sendInvite(body.email, req.cafe!.name, token);
  res.status(201).json({ inviteLink: link, emailed: mailConfigured() });
});

async function ownStaff(cafeId: Id, memberId: string) {
  const member = await CafeMember.findOne({ _id: memberId, cafeId, role: 'CAFE_STAFF' });
  if (!member) throw notFound('Staff member');
  return member;
}
cafeRouter.post('/staff/:id/invite', ownerOnly, limiter(30, 60), async (req, res) => {
  const member = await ownStaff(req.cafe!._id, idParam(req));
  if (member.status !== 'invited') throw new AppError(409, 'ALREADY_JOINED', 'This person has already joined');
  const token = randomToken();
  member.set(invite(token));
  await member.save();
  const user = (await User.findById(member.userId))!;
  res.json({ inviteLink: await sendInvite(user.email!, req.cafe!.name, token), emailed: mailConfigured() });
});
cafeRouter.patch('/staff/:id', ownerOnly, async (req, res) => {
  const body = parse(z.object({ permissions: zPermissions.optional(), active: z.boolean().optional() }), req.body);
  const member = await ownStaff(req.cafe!._id, idParam(req));
  if (body.permissions) member.permissions = body.permissions;
  if (body.active === false) {
    member.status = 'inactive';
    await Session.deleteMany({ userId: member.userId });
  }
  if (body.active === true && member.status === 'inactive') {
    await assertWithinLimit(req.cafe!._id, 'staff');
    const joined = await User.exists({ _id: member.userId, passwordHash: { $exists: true } });
    member.status = joined ? 'active' : 'invited';
  }
  await member.save();
  await audit(req, 'staff.updated', { target: String(member.userId), meta: body });
  res.json({ ok: true });
});
cafeRouter.get('/activity', ownerOnly, async (req, res) => {
  const q = parse(z.object({ userId: zId.optional() }), req.query);
  const logs = await AuditLog.find({ cafeId: req.cafe!._id, ...(q.userId ? { actorId: q.userId } : {}) })
    .sort({ createdAt: -1 }).limit(60).populate<{ actorId: { name?: string } | null }>('actorId', 'name');
  res.json({ activity: logs.map((l) => ({ id: l.id, action: l.action, target: l.target, at: l.createdAt, actor: l.actorId?.name ?? 'System' })) });
});

/* ---------- subscription ---------- */
cafeRouter.get('/subscription', ownerOnly, async (req, res) => {
  const [{ sub, plan, state }, used, plans, invoices] = await Promise.all([
    subscriptionState(req.cafe!._id),
    usage(req.cafe!._id),
    Plan.find({ active: true }).sort({ priceMonthly: 1 }),
    Invoice.find({ cafeId: req.cafe!._id }).sort({ createdAt: -1 }).limit(24),
  ]);
  res.json({ subscription: sub, plan, state, usage: used, plans, invoices, onlinePayments: razorpayConfigured() });
});
cafeRouter.post('/subscription/checkout', ownerOnly, limiter(10, 15), async (req, res) => {
  const { planKey } = parse(z.object({ planKey: zText(20) }), req.body);
  const plan = await Plan.findOne({ key: planKey, active: true });
  if (!plan) throw notFound('Plan');
  const used = await usage(req.cafe!._id);
  for (const key of ['products', 'tables', 'staff'] as const) {
    if (used[key] > plan.limits![key]) throw new AppError(409, 'OVER_LIMIT', `Reduce your ${key} to ${plan.limits![key]} before moving to ${plan.name}`);
  }
  await Invoice.updateMany({ cafeId: req.cafe!._id, status: 'pending' }, { status: 'void' });
  const invoice = await Invoice.create({ cafeId: req.cafe!._id, planKey: plan.key, amount: plan.priceMonthly });
  let checkout = null;
  if (razorpayConfigured() && invoice.amount > 0) {
    invoice.provider = 'razorpay';
    invoice.providerOrderId = await createRazorpayOrder(invoice.amount, invoice.id);
    await invoice.save();
    checkout = { keyId: env.razorpay.keyId, orderId: invoice.providerOrderId, amount: invoice.amount, name: 'LoyalBrew', description: `${plan.name} plan, 30 days` };
  }
  await audit(req, 'subscription.checkout', { target: plan.key });
  res.status(201).json({ invoice, checkout });
});
cafeRouter.post('/subscription/verify', ownerOnly, async (req, res) => {
  const body = parse(z.object({ razorpay_order_id: zText(60), razorpay_payment_id: zText(60), razorpay_signature: zText(128) }), req.body);
  const invoice = await Invoice.findOne({ cafeId: req.cafe!._id, providerOrderId: body.razorpay_order_id });
  if (!invoice) throw notFound('Invoice');
  if (!verifyRazorpaySignature(body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)) {
    throw new AppError(400, 'BAD_SIGNATURE', 'Payment could not be verified');
  }
  await markInvoicePaid(invoice._id, { providerPaymentId: body.razorpay_payment_id });
  await audit(req, 'subscription.paid', { target: invoice.planKey });
  res.json({ ok: true });
});
cafeRouter.post('/subscription/cancel', ownerOnly, async (req, res) => {
  const body = parse(z.object({ cancel: z.boolean(), reason: text(300).default('') }), req.body);
  await Subscription.updateOne({ cafeId: req.cafe!._id }, { cancelRequested: body.cancel, cancelReason: body.cancel ? body.reason : '' });
  await audit(req, body.cancel ? 'subscription.cancel_requested' : 'subscription.cancel_withdrawn');
  res.json({ ok: true });
});
