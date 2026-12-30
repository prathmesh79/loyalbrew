import type { Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { cookieNames, type Audience } from '../middleware/index.js';
import { Cafe, CafeMember, Session, type UserDoc } from '../models/index.js';
import { AppError, DAY, randomToken, sha256 } from '../utils/core.js';

export const hashPassword = (password: string) => bcrypt.hash(password, env.isTest ? 4 : 12);
export const checkPassword = (password: string, hash: string) => bcrypt.compare(password, hash);
/** Compared against when no account exists, so response time does not reveal which emails exist. */
export const DUMMY_HASH = bcrypt.hashSync('no-such-account', env.isTest ? 4 : 12);

const REFRESH_DAYS = 30;
const ACCESS_MINUTES = 15;
const base = { httpOnly: true, sameSite: 'strict' as const, secure: env.isProd };

function setCookies(res: Response, audience: Audience, userId: string, sid: string, refresh?: string) {
  const names = cookieNames(audience);
  const access = jwt.sign({ sub: userId, sid }, env.jwtSecret, { algorithm: 'HS256', expiresIn: `${ACCESS_MINUTES}m` });
  res.cookie(names.access, access, { ...base, path: '/api', maxAge: ACCESS_MINUTES * 60_000 });
  if (refresh) {
    res.cookie(names.refresh, refresh, { ...base, path: '/api/auth', maxAge: REFRESH_DAYS * DAY });
    // Readable flag (no secret) so the web app only asks "who am I?" when a session can exist.
    res.cookie(names.marker, '1', { ...base, httpOnly: false, path: '/', maxAge: REFRESH_DAYS * DAY });
  }
}

export function clearCookies(res: Response, audience: Audience) {
  const names = cookieNames(audience);
  res.clearCookie(names.access, { ...base, path: '/api' });
  res.clearCookie(names.refresh, { ...base, path: '/api/auth' });
  res.clearCookie(names.marker, { ...base, httpOnly: false, path: '/' });
}

export async function startSession(res: Response, user: UserDoc) {
  const audience: Audience = user.role === 'CUSTOMER' ? 'customer' : 'business';
  const secret = randomToken();
  const session = await Session.create({ userId: user._id, tokenHash: sha256(secret), expiresAt: new Date(Date.now() + REFRESH_DAYS * DAY) });
  setCookies(res, audience, user.id, session.id, `${session.id}.${secret}`);
  user.lastLoginAt = new Date();
  await user.save();
}

export async function rotateSession(res: Response, audience: Audience, token: string | undefined) {
  const expired = () => new AppError(401, 'UNAUTHENTICATED', 'Please sign in again');
  const [sid, secret] = (token ?? '').split('.');
  if (!sid || !secret || !/^[a-f\d]{24}$/i.test(sid)) throw expired();
  const session = await Session.findById(sid);
  if (!session || session.expiresAt < new Date()) throw expired();
  const hash = sha256(secret);
  const userId = String(session.userId);
  const next = randomToken();
  const rotated = await Session.updateOne(
    { _id: sid, tokenHash: hash },
    { tokenHash: sha256(next), prevHash: hash, rotatedAt: new Date(), expiresAt: new Date(Date.now() + REFRESH_DAYS * DAY) },
  );
  if (rotated.modifiedCount) {
    setCookies(res, audience, userId, sid, `${sid}.${next}`);
    return userId;
  }
  // Two tabs refreshing together present the previous token within seconds; anything else is replay.
  const current = await Session.findById(sid);
  if (current && current.prevHash === hash && Date.now() - (current.rotatedAt?.getTime() ?? 0) < 10_000) {
    setCookies(res, audience, userId, sid);
    return userId;
  }
  await Session.deleteOne({ _id: sid });
  throw expired();
}

export async function profile(user: UserDoc) {
  const members = await CafeMember.find({ userId: user._id, status: 'active' });
  const cafes = await Cafe.find({ _id: { $in: members.map((m) => m.cafeId) } });
  return {
    id: user.id as string,
    role: user.role,
    name: user.name,
    email: user.email,
    phone: user.phone,
    marketingOptIn: user.marketingOptIn,
    cafes: members.flatMap((m) => {
      const cafe = cafes.find((c) => c.id === String(m.cafeId));
      return cafe
        ? [{ id: cafe.id as string, name: cafe.name, slug: cafe.slug, logoUrl: cafe.logoUrl, status: cafe.status, role: m.role, permissions: m.permissions }]
        : [];
    }),
  };
}
