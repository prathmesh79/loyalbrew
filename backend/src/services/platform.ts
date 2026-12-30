import type { Id } from '../utils/core.js';
/** Cafe provisioning, subscription state and plan limits. */
import type { ClientSession } from 'mongoose';
import {
  Cafe, CafeMember, Invoice, LoyaltyProgram, Plan, PlatformSettings, Product, QrStand, Subscription, Table,
} from '../models/index.js';
import { AppError, DAY, randomCode, slugify } from '../utils/core.js';

export const DEFAULT_PLANS = [
  {
    key: 'STARTER', name: 'Starter', tagline: 'For a single counter finding its regulars', priceMonthly: 49900,
    limits: { products: 100, staff: 2, tables: 10 },
    features: ['Counter and table billing', 'Digital stamp card', 'Bill OTP verification', 'QR stand designs'],
  },
  {
    key: 'GROWTH', name: 'Growth', tagline: 'For busy cafes with a team', priceMonthly: 99900,
    limits: { products: 300, staff: 8, tables: 30 },
    features: ['Everything in Starter', 'Staff accounts and permissions', 'Sales and loyalty reports', 'CSV export'],
  },
  {
    key: 'PREMIUM', name: 'Premium', tagline: 'For large floors and high volume', priceMonthly: 199900,
    limits: { products: 2000, staff: 30, tables: 100 },
    features: ['Everything in Growth', 'Higher catalogue and floor limits', 'Priority onboarding support'],
  },
];

export async function ensurePlatformDefaults() {
  for (const plan of DEFAULT_PLANS) {
    await Plan.updateOne({ key: plan.key }, { $setOnInsert: plan }, { upsert: true });
  }
  await PlatformSettings.updateOne({ key: 'main' }, { $setOnInsert: { key: 'main' } }, { upsert: true });
}

export async function settings() {
  return (await PlatformSettings.findOne({ key: 'main' })) ?? new PlatformSettings();
}

export async function uniqueSlug(name: string) {
  const base = slugify(name);
  let slug = base;
  while (await Cafe.exists({ slug })) slug = `${base}-${randomCode(4).toLowerCase()}`;
  return slug;
}

export async function createCafe(
  input: { name: string; phone?: string; city?: string; address?: string; ownerId: Id },
  session: ClientSession,
) {
  const { trialDays } = await settings();
  const [cafe] = await Cafe.create([{ ...input, slug: await uniqueSlug(input.name) }], { session });
  const cafeId = cafe!._id;
  await CafeMember.create([{ cafeId, userId: input.ownerId, role: 'CAFE_OWNER', permissions: [] }], { session });
  await LoyaltyProgram.create([{ cafeId }], { session });
  await Subscription.create([{ cafeId, planKey: 'STARTER', status: 'trial', periodEnd: new Date(Date.now() + trialDays * DAY) }], { session });
  await QrStand.create([{ cafeId, code: randomCode(8), label: 'Counter', kind: 'qr' }], { session });
  return cafe!;
}

export async function subscriptionState(cafeId: Id) {
  const [sub, { graceDays }] = await Promise.all([Subscription.findOne({ cafeId }), settings()]);
  if (!sub) return { sub: null, plan: null, state: 'expired' as const, usable: false };
  const plan = await Plan.findOne({ key: sub.planKey });
  const now = Date.now();
  const end = sub.periodEnd.getTime();
  let state: 'trial' | 'active' | 'past_due' | 'expired' | 'cancelled';
  if (now <= end) state = sub.status;
  else if (sub.status === 'cancelled' || sub.cancelRequested) state = 'cancelled';
  else if (sub.status === 'active' && now <= end + graceDays * DAY) state = 'past_due';
  else state = 'expired';
  const usable = state === 'trial' || state === 'active' || state === 'past_due' || (state === 'cancelled' && now <= end);
  return { sub, plan, state, usable };
}

export async function assertUsable(cafeId: Id) {
  const s = await subscriptionState(cafeId);
  if (!s.usable) throw new AppError(402, 'SUBSCRIPTION_INACTIVE', 'Your subscription is inactive. Renew it under Subscription.');
  return s;
}

export async function usage(cafeId: Id) {
  const [products, tables, staff] = await Promise.all([
    Product.countDocuments({ cafeId, active: true }),
    Table.countDocuments({ cafeId, archived: false }),
    CafeMember.countDocuments({ cafeId, role: 'CAFE_STAFF', status: { $ne: 'inactive' } }),
  ]);
  return { products, tables, staff };
}

export async function assertWithinLimit(cafeId: Id, resource: 'products' | 'tables' | 'staff') {
  const { plan } = await assertUsable(cafeId);
  const used = (await usage(cafeId))[resource];
  const limit = plan?.limits?.[resource] ?? 0;
  if (used >= limit) throw new AppError(402, 'PLAN_LIMIT', `Your ${plan?.name} plan allows ${limit} ${resource}. Upgrade to add more.`);
}

/** Idempotent: only a pending invoice can become paid. */
export async function markInvoicePaid(invoiceId: Id, details: { reference?: string; providerPaymentId?: string }) {
  const invoice = await Invoice.findOneAndUpdate(
    { _id: invoiceId, status: 'pending' },
    { status: 'paid', paidAt: new Date(), ...details },
    { returnDocument: 'after' },
  );
  if (!invoice) return null;
  const sub = await Subscription.findOne({ cafeId: invoice.cafeId });
  if (sub) {
    const renewing = sub.planKey === invoice.planKey && sub.status === 'active';
    const base = renewing ? Math.max(Date.now(), sub.periodEnd.getTime()) : Date.now();
    sub.set({ planKey: invoice.planKey, status: 'active', periodEnd: new Date(base + 30 * DAY), cancelRequested: false, cancelReason: '' });
    await sub.save();
  }
  return invoice;
}
