import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { mailConfigured, sendMail, sendOtpSms } from '../integrations/index.js';
import { audit, authenticate, cookieNames, limiter, type Audience } from '../middleware/index.js';
import { CafeMember, OtpChallenge, Session, User } from '../models/index.js';
import {
  checkPassword, clearCookies, DUMMY_HASH, hashPassword, profile, rotateSession, startSession,
} from '../services/auth.js';
import { createCafe, settings } from '../services/platform.js';
import { transaction } from '../services/orders.js';
import {
  AppError, hmac, isDuplicate, parse, randomToken, safeEqual, sha256, sixDigits, zEmail, zPassword, zPhone, zText,
} from '../utils/core.js';

export const authRouter = Router();
const zAudience = z.object({ audience: z.enum(['business', 'customer']).default('business') });

authRouter.post('/register', limiter(10, 60), async (req, res) => {
  const body = parse(
    z.object({
      name: zText(80), email: zEmail, password: zPassword, cafeName: zText(80),
      phone: zPhone, city: zText(60).default('Nagpur'),
    }),
    req.body,
  );
  if (!(await settings()).registrationOpen) throw new AppError(403, 'CLOSED', 'New registrations are paused. Please contact us.');
  const passwordHash = await hashPassword(body.password);
  let user;
  try {
    user = await transaction(async (session) => {
      // The phone is stored on the cafe; user.phone is reserved for OTP customer accounts.
      const [created] = await User.create([{ role: 'CAFE_OWNER', name: body.name, email: body.email, passwordHash }], { session });
      const cafe = await createCafe({ name: body.cafeName, phone: body.phone, city: body.city, ownerId: created!._id }, session);
      await audit(req, 'cafe.registered', { cafeId: cafe._id, actorId: created!._id, target: cafe.name });
      return created!;
    });
  } catch (e) {
    if (isDuplicate(e)) throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    throw e;
  }
  await startSession(res, user);
  res.status(201).json({ user: await profile(user) });
});

authRouter.post('/login', limiter(10, 15, { failuresOnly: true }), async (req, res) => {
  const body = parse(z.object({ email: zEmail, password: z.string().min(1).max(72) }), req.body);
  const user = await User.findOne({ email: body.email, role: { $ne: 'CUSTOMER' } }).select('+passwordHash');
  const ok = await checkPassword(body.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user?.passwordHash || !ok || user.status !== 'active') {
    throw new AppError(401, 'BAD_CREDENTIALS', 'Email or password is incorrect');
  }
  if (user.role === 'CAFE_STAFF' && !(await CafeMember.exists({ userId: user._id, status: 'active' }))) {
    throw new AppError(403, 'DEACTIVATED', 'Your staff access has been deactivated');
  }
  await startSession(res, user);
  res.json({ user: await profile(user) });
});

authRouter.post('/refresh', limiter(120, 15), async (req, res) => {
  const { audience } = parse(zAudience, req.body);
  try {
    await rotateSession(res, audience, req.cookies?.[cookieNames(audience).refresh]);
  } catch (e) {
    clearCookies(res, audience);
    throw e;
  }
  res.json({ ok: true });
});

async function logout(req: Request, res: Response) {
  const { audience } = parse(zAudience, req.body);
  const [sid, secret] = String(req.cookies?.[cookieNames(audience).refresh] ?? '').split('.');
  if (sid && secret && /^[a-f\d]{24}$/i.test(sid)) await Session.deleteOne({ _id: sid, tokenHash: sha256(secret) });
  clearCookies(res, audience);
  res.json({ ok: true });
}
authRouter.post('/logout', logout);

authRouter.get('/me', (req, res, next) => {
  const audience: Audience = req.query.audience === 'customer' ? 'customer' : 'business';
  return authenticate(audience)(req, res, next);
}, async (req, res) => {
  res.json({ user: await profile((await User.findById(req.user!.id))!) });
});

authRouter.post('/forgot-password', limiter(5, 30), async (req, res) => {
  const { email } = parse(z.object({ email: zEmail }), req.body);
  const user = await User.findOne({ email, role: { $ne: 'CUSTOMER' }, status: 'active' });
  if (user) {
    const token = randomToken();
    await User.updateOne({ _id: user._id }, { resetHash: sha256(token), resetExpires: new Date(Date.now() + 30 * 60_000) });
    await sendMail(email, 'Reset your LoyalBrew password', `Reset your password (valid 30 minutes):\n${env.appUrl}/reset-password?token=${token}`)
      .catch((e) => console.error('Password reset email failed', e.message));
  }
  res.json({ message: 'If that email has an account, a reset link is on its way.', emailDelivery: mailConfigured() });
});

authRouter.post('/reset-password', limiter(10, 30), async (req, res) => {
  const body = parse(z.object({ token: z.string().min(20).max(100), password: zPassword }), req.body);
  const user = await User.findOneAndUpdate(
    { resetHash: sha256(body.token), resetExpires: { $gt: new Date() } },
    { $set: { passwordHash: await hashPassword(body.password) }, $unset: { resetHash: 1, resetExpires: 1 } },
  );
  if (!user) throw new AppError(400, 'BAD_TOKEN', 'This reset link is invalid or has expired');
  await Session.deleteMany({ userId: user._id });
  await audit(req, 'auth.password_reset', { actorId: user._id });
  res.json({ message: 'Password updated. You can sign in now.' });
});

authRouter.post('/accept-invite', limiter(10, 30), async (req, res) => {
  const body = parse(z.object({ token: z.string().min(20).max(100), password: zPassword }), req.body);
  const member = await CafeMember.findOneAndUpdate(
    { inviteHash: sha256(body.token), inviteExpires: { $gt: new Date() }, status: 'invited' },
    { $set: { status: 'active' }, $unset: { inviteHash: 1, inviteExpires: 1 } },
  );
  if (!member) throw new AppError(400, 'BAD_TOKEN', 'This invitation is invalid or has expired');
  const user = (await User.findById(member.userId))!;
  await User.updateOne({ _id: user._id }, { passwordHash: await hashPassword(body.password) });
  await audit(req, 'staff.invite_accepted', { cafeId: member.cafeId, actorId: user._id });
  await startSession(res, user);
  res.json({ user: await profile(user) });
});

/* ---------- customer mobile OTP ---------- */
authRouter.post('/otp/request', limiter(8, 15), async (req, res) => {
  const { phone } = parse(z.object({ phone: zPhone }), req.body);
  const existing = await OtpChallenge.findOne({ phone });
  if (existing && Date.now() - existing.sentAt.getTime() < 30_000) {
    throw new AppError(429, 'TOO_SOON', 'Please wait 30 seconds before requesting another code');
  }
  const code = sixDigits();
  await OtpChallenge.updateOne(
    { phone },
    { codeHash: hmac(`login|${phone}|${code}`), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + 5 * 60_000) },
    { upsert: true },
  );
  try {
    await sendOtpSms(phone, code);
  } catch (e) {
    await OtpChallenge.deleteOne({ phone });
    throw e;
  }
  res.json({ message: 'Code sent', expiresInSeconds: 300 });
});

authRouter.post('/otp/verify', limiter(20, 15, { failuresOnly: true }), async (req, res) => {
  const body = parse(
    z.object({ phone: zPhone, code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'), name: z.string().trim().max(80).optional() }),
    req.body,
  );
  const challenge = await OtpChallenge.findOneAndUpdate(
    { phone: body.phone, attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } },
    { $inc: { attempts: 1 } },
  );
  if (!challenge) throw new AppError(400, 'OTP_EXPIRED', 'This code has expired. Request a new one.');
  if (!safeEqual(challenge.codeHash, hmac(`login|${body.phone}|${body.code}`))) {
    throw new AppError(400, 'BAD_OTP', 'That code is not correct');
  }
  const used = await OtpChallenge.deleteOne({ _id: challenge._id, codeHash: challenge.codeHash });
  if (!used.deletedCount) throw new AppError(400, 'OTP_EXPIRED', 'This code has already been used');
  let user = await User.findOne({ phone: body.phone, role: 'CUSTOMER' });
  user ??= await User.create({ role: 'CUSTOMER', phone: body.phone, name: body.name ?? '' });
  if (user.status !== 'active') throw new AppError(403, 'DEACTIVATED', 'This account is disabled');
  await startSession(res, user);
  res.json({ user: await profile(user) });
});
