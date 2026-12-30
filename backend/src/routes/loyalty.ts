import { Router } from 'express';
import { z } from 'zod';
import { authenticate, limiter, requireRole } from '../middleware/index.js';
import { Cafe, LoyaltyProgram, Membership, Redemption, StampTransaction, User } from '../models/index.js';
import { cafeBySlug, claimBill, createRedemption, loyaltyHome } from '../services/loyalty.js';
import { idParam, notFound, parse, zText } from '../utils/core.js';

export const loyaltyRouter = Router();
loyaltyRouter.use(authenticate('customer'), requireRole('CUSTOMER'));

const slugOf = (value: unknown) => parse(z.string().max(60), value);

loyaltyRouter.get('/memberships', async (req, res) => {
  const memberships = await Membership.find({ customerId: req.user!.id }).sort({ lastVisitAt: -1 });
  const ids = memberships.map((m) => m.cafeId);
  const [cafes, programs] = await Promise.all([Cafe.find({ _id: { $in: ids }, status: 'active' }), LoyaltyProgram.find({ cafeId: { $in: ids } })]);
  res.json({
    cafes: memberships.flatMap((m) => {
      const cafe = cafes.find((c) => c.id === String(m.cafeId));
      if (!cafe) return [];
      const program = programs.find((p) => String(p.cafeId) === cafe.id);
      return [{ name: cafe.name, slug: cafe.slug, logoUrl: cafe.logoUrl, city: cafe.city, balance: Math.max(0, m.balance), visits: m.visits, cardSize: program?.cardSize ?? 10 }];
    }),
  });
});

loyaltyRouter.patch('/profile', async (req, res) => {
  const body = parse(z.object({ name: zText(80), marketingOptIn: z.boolean() }).partial(), req.body);
  await User.updateOne({ _id: req.user!.id }, body);
  res.json({ ok: true });
});

loyaltyRouter.get('/:slug', async (req, res) => {
  res.json(await loyaltyHome(await cafeBySlug(slugOf(req.params.slug)), req.user!.id));
});

loyaltyRouter.get('/:slug/history', async (req, res) => {
  const cafe = await cafeBySlug(slugOf(req.params.slug));
  res.json({ history: await StampTransaction.find({ cafeId: cafe._id, customerId: req.user!.id }).sort({ createdAt: -1 }).limit(100) });
});

loyaltyRouter.post('/:slug/claim', limiter(5, 60, { byUser: true, failuresOnly: true }), async (req, res) => {
  const body = parse(
    z.object({ billNo: z.coerce.number().int().min(1).max(999_999_999), code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit bill code') }),
    req.body,
  );
  const cafe = await cafeBySlug(slugOf(req.params.slug));
  res.json(await claimBill(cafe, req.user!.id, body.billNo, body.code));
});

loyaltyRouter.post('/:slug/rewards/:id/token', limiter(20, 10, { byUser: true }), async (req, res) => {
  const cafe = await cafeBySlug(slugOf(req.params.slug));
  res.status(201).json(await createRedemption(cafe, req.user!.id, idParam(req)));
});

loyaltyRouter.get('/:slug/redemptions/:id', async (req, res) => {
  const cafe = await cafeBySlug(slugOf(req.params.slug));
  const redemption = await Redemption.findOne({ _id: idParam(req), cafeId: cafe._id, customerId: req.user!.id });
  if (!redemption) throw notFound('Redemption');
  const expired = redemption.status === 'pending' && redemption.expiresAt <= new Date();
  res.json({ status: expired ? 'expired' : redemption.status });
});
