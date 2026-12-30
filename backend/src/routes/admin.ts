import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { sendMail } from '../integrations/index.js';
import { audit, authenticate, requireRole } from '../middleware/index.js';
import {
  AuditLog, Cafe, CafeMember, ContactMessage, Invoice, Membership, Order, Plan, PlatformSettings, Subscription, User,
} from '../models/index.js';
import { transaction } from '../services/orders.js';
import { createCafe, markInvoicePaid, settings, subscriptionState, usage } from '../services/platform.js';
import {
  AppError, DAY, dateRange, escapeRegex, idParam, isDuplicate, notFound, parse, randomToken, sha256, zEmail, zPaise, zPhone, zText,
} from '../utils/core.js';

export const adminRouter = Router();
adminRouter.use(authenticate('business'), requireRole('SUPER_ADMIN'));

const page = z.coerce.number().int().min(1).default(1);

adminRouter.get('/stats', async (req, res) => {
  const range = dateRange(req.query);
  const paidRange = { status: 'paid', paidAt: { $gte: range.start, $lt: range.end } };
  const day = { $dateToString: { date: '$paidAt', format: '%Y-%m-%d', timezone: 'Asia/Kolkata' } };
  const [cafes, activeCafes, customers, subs, sales, revenue, allRevenue, pending, topCafes, unread] = await Promise.all([
    Cafe.countDocuments(),
    Cafe.countDocuments({ status: 'active' }),
    User.countDocuments({ role: 'CUSTOMER' }),
    Subscription.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    Order.aggregate([{ $match: paidRange }, { $group: { _id: day, orders: { $sum: 1 }, value: { $sum: '$total' } } }, { $sort: { _id: 1 } }]),
    Invoice.aggregate([{ $match: paidRange }, { $group: { _id: day, value: { $sum: '$amount' } } }, { $sort: { _id: 1 } }]),
    Invoice.aggregate([{ $match: { status: 'paid' } }, { $group: { _id: null, value: { $sum: '$amount' } } }]),
    Invoice.countDocuments({ status: 'pending' }),
    Order.aggregate([
      { $match: paidRange },
      { $group: { _id: '$cafeId', orders: { $sum: 1 }, value: { $sum: '$total' } } },
      { $sort: { orders: -1 } },
      { $limit: 8 },
      { $lookup: { from: 'cafes', localField: '_id', foreignField: '_id', as: 'cafe' } },
    ]),
    ContactMessage.countDocuments({ handled: false }),
  ]);
  res.json({
    from: range.from, to: range.to, cafes, activeCafes, customers, pendingInvoices: pending, unreadMessages: unread,
    subscriptions: subs.map((s) => ({ key: s._id, count: s.n })),
    platformRevenue: allRevenue[0]?.value ?? 0,
    revenueSeries: revenue.map((r) => ({ key: r._id, value: r.value })),
    usageSeries: sales.map((r) => ({ key: r._id, orders: r.orders, value: r.value })),
    topCafes: topCafes.map((c) => ({ name: c.cafe[0]?.name ?? 'Removed', orders: c.orders, value: c.value })),
  });
});

adminRouter.get('/cafes', async (req, res) => {
  const q = parse(z.object({ search: z.string().max(60).default(''), page }), req.query);
  const filter = q.search ? { name: new RegExp(escapeRegex(q.search), 'i') } : {};
  const [rows, total] = await Promise.all([
    Cafe.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * 25).limit(25).populate<{ ownerId: { name: string; email: string } }>('ownerId', 'name email'),
    Cafe.countDocuments(filter),
  ]);
  const cafes = await Promise.all(
    rows.map(async (c) => {
      const [{ sub, state }, used, orders, customers] = await Promise.all([
        subscriptionState(c._id), usage(c._id), Order.countDocuments({ cafeId: c._id, status: 'paid' }), Membership.countDocuments({ cafeId: c._id }),
      ]);
      return {
        _id: c.id, name: c.name, slug: c.slug, city: c.city, phone: c.phone, address: c.address, status: c.status, createdAt: c.createdAt,
        owner: c.ownerId ? { name: c.ownerId.name, email: c.ownerId.email } : null,
        planKey: sub?.planKey, subscriptionState: state, periodEnd: sub?.periodEnd, usage: used, orders, customers,
      };
    }),
  );
  res.json({ cafes, total, pages: Math.max(1, Math.ceil(total / 25)) });
});

const cafeFields = z.object({ name: zText(80), city: zText(60), phone: z.union([zPhone, z.literal('')]), address: z.string().trim().max(250) });

adminRouter.post('/cafes', async (req, res) => {
  const body = parse(cafeFields.partial({ phone: true, address: true }).extend({ ownerName: zText(80), ownerEmail: zEmail }), req.body);
  const token = randomToken();
  let cafe;
  try {
    cafe = await transaction(async (session) => {
      const [owner] = await User.create([{ role: 'CAFE_OWNER', name: body.ownerName, email: body.ownerEmail }], { session });
      const created = await createCafe({ name: body.name, city: body.city, phone: body.phone, address: body.address, ownerId: owner!._id }, session);
      // The owner sets their own password through the invitation.
      await CafeMember.updateOne(
        { cafeId: created._id, userId: owner!._id },
        { status: 'invited', inviteHash: sha256(token), inviteExpires: new Date(Date.now() + 7 * DAY) },
        { session },
      );
      return created;
    });
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'EMAIL_TAKEN', 'That email already has an account');
    throw e;
  }
  const inviteLink = `${env.appUrl}/accept-invite?token=${token}`;
  await sendMail(body.ownerEmail, `Your LoyalBrew account for ${body.name}`, `Set your password (valid 7 days):\n${inviteLink}`)
    .catch((e) => console.error('Owner invite email failed', e.message));
  await audit(req, 'admin.cafe_created', { cafeId: cafe._id, target: cafe.name });
  res.status(201).json({ id: cafe.id, inviteLink });
});

adminRouter.patch('/cafes/:id', async (req, res) => {
  const body = parse(cafeFields.partial().extend({ status: z.enum(['active', 'suspended']).optional() }), req.body);
  const cafe = await Cafe.findByIdAndUpdate(idParam(req), body, { returnDocument: 'after' });
  if (!cafe) throw notFound('Cafe');
  await audit(req, body.status ? `admin.cafe_${body.status}` : 'admin.cafe_updated', { cafeId: cafe._id, target: cafe.name });
  res.json({ ok: true });
});

adminRouter.patch('/subscriptions/:cafeId', async (req, res) => {
  const body = parse(
    z.object({ planKey: zText(20), status: z.enum(['trial', 'active', 'cancelled']), periodEnd: z.coerce.date() }).partial(),
    req.body,
  );
  if (body.planKey && !(await Plan.exists({ key: body.planKey }))) throw notFound('Plan');
  const sub = await Subscription.findOneAndUpdate({ cafeId: idParam(req, 'cafeId') }, body, { returnDocument: 'after' });
  if (!sub) throw notFound('Subscription');
  await audit(req, 'admin.subscription_updated', { cafeId: sub.cafeId, meta: body });
  res.json({ subscription: sub });
});

adminRouter.get('/subscriptions', async (_req, res) => {
  const subs = await Subscription.find().sort({ periodEnd: 1 }).limit(500).populate<{ cafeId: { _id: unknown; name: string } }>('cafeId', 'name');
  const invoices = await Invoice.find().sort({ createdAt: -1 }).limit(100).populate<{ cafeId: { _id: unknown; name: string } }>('cafeId', 'name');
  res.json({
    subscriptions: await Promise.all(
      subs.filter((s) => s.cafeId).map(async (s) => ({
        cafeId: String(s.cafeId._id), cafe: s.cafeId.name, planKey: s.planKey, status: s.status, periodEnd: s.periodEnd,
        state: (await subscriptionState(String(s.cafeId._id))).state, cancelRequested: s.cancelRequested, cancelReason: s.cancelReason,
      })),
    ),
    invoices: invoices.map((i) => ({
      _id: i.id, cafe: i.cafeId?.name ?? 'Removed', planKey: i.planKey, amount: i.amount, status: i.status,
      provider: i.provider, reference: i.reference || i.providerPaymentId, createdAt: i.createdAt, paidAt: i.paidAt,
    })),
  });
});

adminRouter.post('/invoices/:id/mark-paid', async (req, res) => {
  const { reference } = parse(z.object({ reference: zText(80) }), req.body);
  const invoice = await markInvoicePaid(idParam(req), { reference });
  if (!invoice) throw new AppError(409, 'NOT_PENDING', 'Only pending invoices can be marked paid');
  await audit(req, 'admin.invoice_marked_paid', { cafeId: invoice.cafeId, meta: { reference, amount: invoice.amount } });
  res.json({ ok: true });
});
adminRouter.post('/invoices/:id/void', async (req, res) => {
  const invoice = await Invoice.findOneAndUpdate({ _id: idParam(req), status: 'pending' }, { status: 'void' });
  if (!invoice) throw new AppError(409, 'NOT_PENDING', 'Only pending invoices can be voided');
  await audit(req, 'admin.invoice_voided', { cafeId: invoice.cafeId });
  res.json({ ok: true });
});

const planBody = z.object({
  name: zText(40), tagline: z.string().trim().max(120), priceMonthly: zPaise,
  limits: z.object({ products: z.number().int().min(1), staff: z.number().int().min(0), tables: z.number().int().min(0) }),
  features: z.array(zText(120)).max(12), active: z.boolean(),
});
adminRouter.get('/plans', async (_req, res) => {
  res.json({ plans: await Plan.find().sort({ priceMonthly: 1 }) });
});
adminRouter.post('/plans', async (req, res) => {
  const body = parse(planBody.extend({ key: z.string().trim().toUpperCase().regex(/^[A-Z0-9_]{2,20}$/) }), req.body);
  const plan = await Plan.create(body);
  await audit(req, 'admin.plan_created', { target: plan.key });
  res.status(201).json({ plan });
});
adminRouter.patch('/plans/:id', async (req, res) => {
  const plan = await Plan.findByIdAndUpdate(idParam(req), parse(planBody.partial(), req.body), { returnDocument: 'after', runValidators: true });
  if (!plan) throw notFound('Plan');
  await audit(req, 'admin.plan_updated', { target: plan.key });
  res.json({ plan });
});

adminRouter.get('/audit-logs', async (req, res) => {
  const q = parse(z.object({ page, action: z.string().max(60).default('') }), req.query);
  const filter = q.action ? { action: new RegExp(escapeRegex(q.action), 'i') } : {};
  const [logs, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * 40).limit(40)
      .populate<{ actorId: { name?: string; email?: string } | null }>('actorId', 'name email')
      .populate<{ cafeId: { name?: string } | null }>('cafeId', 'name'),
    AuditLog.countDocuments(filter),
  ]);
  res.json({
    total, pages: Math.max(1, Math.ceil(total / 40)),
    logs: logs.map((l) => ({
      id: l.id, action: l.action, target: l.target, at: l.createdAt, ip: l.ip,
      actor: l.actorId?.name || l.actorId?.email || 'System', cafe: l.cafeId?.name ?? '',
    })),
  });
});

adminRouter.get('/messages', async (_req, res) => {
  res.json({ messages: await ContactMessage.find().sort({ createdAt: -1 }).limit(200) });
});
adminRouter.patch('/messages/:id', async (req, res) => {
  const { handled } = parse(z.object({ handled: z.boolean() }), req.body);
  if (!mongoose.isValidObjectId(idParam(req))) throw notFound('Message');
  await ContactMessage.updateOne({ _id: idParam(req) }, { handled });
  res.json({ ok: true });
});

adminRouter.get('/settings', async (_req, res) => res.json({ settings: await settings() }));
adminRouter.patch('/settings', async (req, res) => {
  const body = parse(
    z.object({
      supportEmail: z.union([zEmail, z.literal('')]), supportPhone: z.string().trim().max(20),
      trialDays: z.number().int().min(0).max(90), graceDays: z.number().int().min(0).max(30), registrationOpen: z.boolean(),
    }).partial(),
    req.body,
  );
  const updated = await PlatformSettings.findOneAndUpdate({ key: 'main' }, body, { returnDocument: 'after', upsert: true });
  await audit(req, 'admin.settings_updated', { meta: body });
  res.json({ settings: updated });
});
