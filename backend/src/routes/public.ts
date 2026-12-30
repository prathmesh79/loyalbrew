import { Router } from 'express';
import { z } from 'zod';
import { verifyRazorpayWebhook } from '../integrations/index.js';
import { limiter } from '../middleware/index.js';
import { ContactMessage, Invoice, LoyaltyProgram, Plan, QrStand } from '../models/index.js';
import { cafeBySlug, publicCafe } from '../services/loyalty.js';
import { markInvoicePaid, settings } from '../services/platform.js';
import { AppError, parse, zEmail, zText } from '../utils/core.js';

export const publicRouter = Router();

publicRouter.get('/plans', async (_req, res) => {
  const [plans, s] = await Promise.all([Plan.find({ active: true }).sort({ priceMonthly: 1 }), settings()]);
  res.json({ plans, trialDays: s.trialDays, supportEmail: s.supportEmail, supportPhone: s.supportPhone, registrationOpen: s.registrationOpen });
});

publicRouter.get('/cafes/:slug', async (req, res) => {
  const cafe = await cafeBySlug(String(req.params.slug));
  const program = await LoyaltyProgram.findOne({ cafeId: cafe._id });
  res.json({ cafe: publicCafe(cafe), cardSize: program?.cardSize ?? 10, welcome: program?.welcome ?? '' });
});

/* Counts a visit to a stand. It never awards anything. */
publicRouter.post('/cafes/:slug/scan', limiter(30, 10), async (req, res) => {
  const { code } = parse(z.object({ code: z.string().max(12) }), req.body);
  const cafe = await cafeBySlug(String(req.params.slug));
  await QrStand.updateOne({ cafeId: cafe._id, code, active: true }, { $inc: { scans: 1 }, lastScanAt: new Date() });
  res.json({ ok: true });
});

publicRouter.post('/contact', limiter(5, 60), async (req, res) => {
  const body = parse(
    z.object({
      name: zText(80), email: zEmail, phone: z.string().trim().max(20).default(''),
      cafeName: z.string().trim().max(80).default(''), message: zText(1500),
    }),
    req.body,
  );
  await ContactMessage.create(body);
  res.status(201).json({ message: 'Thank you. We will be in touch.' });
});

publicRouter.post('/webhooks/razorpay', async (req, res) => {
  if (!req.rawBody || !verifyRazorpayWebhook(req.rawBody, req.get('x-razorpay-signature') ?? '')) {
    throw new AppError(400, 'BAD_SIGNATURE', 'Invalid signature');
  }
  const payment = req.body?.payload?.payment?.entity;
  if (req.body?.event === 'payment.captured' && typeof payment?.order_id === 'string') {
    const invoice = await Invoice.findOne({ providerOrderId: payment.order_id });
    if (invoice && invoice.amount === payment.amount) await markInvoicePaid(invoice._id, { providerPaymentId: String(payment.id) });
  }
  res.json({ ok: true });
});
