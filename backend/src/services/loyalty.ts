import type { Id } from '../utils/core.js';
import {
  BillOtp, Cafe, LoyaltyProgram, Membership, Order, Redemption, Reward, StampTransaction, User, type CafeDoc,
} from '../models/index.js';
import { AppError, DAY, hmac, maskPhone, notFound, randomToken, safeEqual, sha256 } from '../utils/core.js';
import { billCodeHash, transaction } from './orders.js';

export const MAX_ATTEMPTS = 5;

export async function cafeBySlug(slug: string) {
  const cafe = await Cafe.findOne({ slug: slug.toLowerCase() });
  if (!cafe) throw notFound('Cafe');
  if (cafe.status === 'suspended') throw new AppError(403, 'CAFE_SUSPENDED', 'This cafe is not available right now');
  return cafe;
}

export const publicCafe = (cafe: CafeDoc) => ({
  name: cafe.name, slug: cafe.slug, logoUrl: cafe.logoUrl, coverUrl: cafe.coverUrl, about: cafe.about,
  address: cafe.address, city: cafe.city, phone: cafe.phone, hours: cafe.hours,
});

const invalid = () => new AppError(400, 'INVALID_CODE', 'That bill number and code do not match');

export async function claimBill(cafe: CafeDoc, customerId: string, billNo: number, code: string) {
  const order = await Order.findOne({ cafeId: cafe._id, orderNo: billNo });
  const existing = order && (await BillOtp.findOne({ cafeId: cafe._id, orderId: order._id }));
  if (!order || !existing) throw invalid();
  if (existing.status === 'claimed') throw new AppError(409, 'ALREADY_CLAIMED', 'A stamp has already been collected for this bill');
  if (order.status === 'open') throw new AppError(409, 'NOT_PAID', 'This bill is not marked paid yet. Please try again after paying.');
  if (existing.status === 'void' || order.status !== 'paid') throw new AppError(409, 'BILL_VOID', 'This bill is not eligible for a stamp');
  if (existing.expiresAt <= new Date()) throw new AppError(410, 'EXPIRED', 'This bill code has expired');

  // Spend an attempt atomically before comparing, so parallel guesses cannot exceed the limit.
  const otp = await BillOtp.findOneAndUpdate(
    { _id: existing._id, status: 'active', attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!otp) {
    const now = await BillOtp.findById(existing._id);
    if (now?.status === 'claimed') throw new AppError(409, 'ALREADY_CLAIMED', 'A stamp has already been collected for this bill');
    throw new AppError(429, 'LOCKED', 'Too many wrong codes for this bill. Please ask the cafe for help.');
  }
  if (!safeEqual(otp.codeHash, billCodeHash(cafe._id, code))) throw invalid();

  const program = await LoyaltyProgram.findOne({ cafeId: cafe._id });
  if (!program?.active) throw new AppError(409, 'PROGRAM_PAUSED', 'Stamp collection is paused at this cafe');
  const stamps = program.stampsPerBill;

  const membership = await transaction(async (session) => {
    const claimed = await BillOtp.updateOne(
      { _id: otp._id, status: 'active', expiresAt: { $gt: new Date() } },
      { status: 'claimed', claimedBy: customerId, claimedAt: new Date() },
      { session },
    );
    if (!claimed.modifiedCount) throw new AppError(409, 'ALREADY_CLAIMED', 'A stamp has already been collected for this bill');
    if (!(await Order.exists({ _id: order._id, status: 'paid' }).session(session))) {
      throw new AppError(409, 'BILL_VOID', 'This bill is not eligible for a stamp');
    }
    await StampTransaction.create(
      [{ cafeId: cafe._id, customerId, orderId: order._id, type: 'earn', delta: stamps, note: `Bill #${order.orderNo}` }],
      { session },
    );
    return Membership.findOneAndUpdate(
      { cafeId: cafe._id, customerId },
      { $inc: { balance: stamps, lifetime: stamps, visits: 1 }, lastVisitAt: new Date() },
      { upsert: true, returnDocument: 'after', session },
    );
  });

  const before = membership!.balance - stamps;
  const unlocked = await Reward.find({
    cafeId: cafe._id,
    active: true,
    requiredStamps: { $gt: before, $lte: membership!.balance },
    $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }],
  });
  return { added: stamps, balance: membership!.balance, unlocked: unlocked.map((r) => ({ id: r.id, title: r.title })) };
}

export async function loyaltyHome(cafe: CafeDoc, customerId: string) {
  const [program, membership, rewards, activity, used] = await Promise.all([
    LoyaltyProgram.findOne({ cafeId: cafe._id }),
    Membership.findOne({ cafeId: cafe._id, customerId }),
    Reward.find({ cafeId: cafe._id, active: true, $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }] }).sort({ requiredStamps: 1 }),
    StampTransaction.find({ cafeId: cafe._id, customerId }).sort({ createdAt: -1 }).limit(5),
    Redemption.find({ cafeId: cafe._id, customerId, status: 'redeemed' }),
  ]);
  const balance = Math.max(0, membership?.balance ?? 0);
  const live = await Redemption.find({ cafeId: cafe._id, customerId, status: 'pending', expiresAt: { $gt: new Date() }, nonce: { $ne: '' } });
  const list = rewards.map((r) => {
    const times = used.filter((u) => String(u.rewardId) === r.id).length;
    const exhausted = r.maxPerCustomer > 0 && times >= r.maxPerCustomer;
    return {
      id: r.id as string, title: r.title, description: r.description, imageUrl: r.imageUrl,
      requiredStamps: r.requiredStamps, endsAt: r.endsAt, exhausted,
      available: !exhausted && balance >= r.requiredStamps,
      codeExpiresAt: live.find((c) => String(c.rewardId) === r.id)?.expiresAt ?? null,
      remaining: Math.max(0, r.requiredStamps - balance),
    };
  });
  return {
    cafe: publicCafe(cafe),
    program: {
      active: program?.active ?? false, cardSize: program?.cardSize ?? 10, welcome: program?.welcome ?? '',
      stampsPerBill: program?.stampsPerBill ?? 1, minBill: program?.minBill ?? 0, otpHours: program?.otpHours ?? 24,
    },
    balance,
    visits: membership?.visits ?? 0,
    rewards: list,
    nextReward: list.find((r) => !r.exhausted && r.remaining > 0) ?? null,
    activity,
  };
}

export async function createRedemption(cafe: CafeDoc, customerId: string, rewardId: string) {
  const reward = await Reward.findOne({ _id: rewardId, cafeId: cafe._id, active: true });
  if (!reward || (reward.endsAt && reward.endsAt <= new Date())) throw notFound('Reward');
  const membership = await Membership.findOne({ cafeId: cafe._id, customerId });
  if (!membership || membership.balance < reward.requiredStamps) {
    throw new AppError(409, 'NOT_ENOUGH_STAMPS', 'You have not collected enough stamps for this reward yet');
  }
  if (reward.maxPerCustomer > 0) {
    const times = await Redemption.countDocuments({ cafeId: cafe._id, customerId, rewardId, status: 'redeemed' });
    if (times >= reward.maxPerCustomer) throw new AppError(409, 'LIMIT_REACHED', 'You have already used this reward');
  }
  const existing = await Redemption.findOne({ cafeId: cafe._id, customerId, rewardId, status: 'pending' });
  if (existing?.nonce && existing.expiresAt > new Date() && existing.stamps === reward.requiredStamps) {
    return { id: existing.id as string, token: redemptionCode(existing.nonce), expiresAt: existing.expiresAt, title: reward.title };
  }
  await Redemption.updateMany({ cafeId: cafe._id, customerId, rewardId, status: 'pending' }, { status: 'cancelled' });
  const nonce = randomToken(16);
  const token = redemptionCode(nonce);
  const validUntil = Date.now() + CODE_DAYS * DAY;
  const redemption = await Redemption.create({
    cafeId: cafe._id, customerId, rewardId, rewardTitle: reward.title, stamps: reward.requiredStamps,
    tokenHash: sha256(token), nonce, expiresAt: new Date(Math.min(validUntil, reward.endsAt?.getTime() ?? validUntil)),
  });
  return { id: redemption.id as string, token, expiresAt: redemption.expiresAt, title: reward.title };
}

/** How long a customer's reward code stays usable once shown. */
export const CODE_DAYS = 30;
const redemptionCode = (nonce: string) =>
  Array.from(Buffer.from(hmac(`redeem|${nonce}`).slice(0, 16), 'hex'), (byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[byte % 32]).join('');

async function pendingByToken(cafeId: Id, token: string) {
  const redemption = await Redemption.findOne({ cafeId, tokenHash: sha256(token) });
  if (!redemption) throw notFound('Redemption code');
  if (redemption.status === 'redeemed') throw new AppError(409, 'ALREADY_REDEEMED', 'This code has already been redeemed');
  if (redemption.status !== 'pending' || redemption.expiresAt <= new Date()) {
    throw new AppError(410, 'EXPIRED', 'This code has expired. Ask the customer to generate a new one.');
  }
  return redemption;
}

export async function lookupRedemption(cafeId: Id, token: string) {
  const redemption = await pendingByToken(cafeId, token);
  const [customer, membership, reward] = await Promise.all([
    User.findById(redemption.customerId),
    Membership.findOne({ cafeId, customerId: redemption.customerId }),
    Reward.findOne({ _id: redemption.rewardId, cafeId }),
  ]);
  return {
    title: redemption.rewardTitle,
    stamps: redemption.stamps,
    description: reward?.description ?? '',
    customer: { name: customer?.name || 'Guest', phone: maskPhone(customer?.phone) },
    balance: membership?.balance ?? 0,
    eligible: Boolean(reward?.active) && (membership?.balance ?? 0) >= redemption.stamps,
    expiresAt: redemption.expiresAt,
  };
}

export async function confirmRedemption(cafeId: Id, staffId: string, token: string) {
  const redemption = await pendingByToken(cafeId, token);
  return transaction(async (session) => {
    const marked = await Redemption.updateOne(
      { _id: redemption._id, cafeId, status: 'pending', expiresAt: { $gt: new Date() } },
      { status: 'redeemed', redeemedAt: new Date(), redeemedBy: staffId },
      { session },
    );
    if (!marked.modifiedCount) throw new AppError(409, 'ALREADY_REDEEMED', 'This code has already been used');
    if (!(await Reward.exists({ _id: redemption.rewardId, cafeId, active: true }).session(session))) {
      throw new AppError(409, 'NOT_ELIGIBLE', 'This reward is no longer offered');
    }
    const debited = await Membership.updateOne(
      { cafeId, customerId: redemption.customerId, balance: { $gte: redemption.stamps } },
      { $inc: { balance: -redemption.stamps, redeemed: 1 } },
      { session },
    );
    if (!debited.modifiedCount) throw new AppError(409, 'NOT_ENOUGH_STAMPS', 'The customer no longer has enough stamps');
    await StampTransaction.create(
      [{ cafeId, customerId: redemption.customerId, type: 'redeem', delta: -redemption.stamps, note: redemption.rewardTitle }],
      { session },
    );
    return { id: redemption.id as string, title: redemption.rewardTitle, stamps: redemption.stamps };
  });
}
