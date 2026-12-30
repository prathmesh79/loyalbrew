import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt from 'jsonwebtoken';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { AuditLog, Cafe, CafeMember, Session, User, type CafeDoc, type Permission, type Role } from '../models/index.js';
import { AppError, isDuplicate, type Id } from '../utils/core.js';

export interface AuthUser {
  id: string;
  role: Role;
  sid: string;
  name: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      cafe?: CafeDoc;
      member?: { role: 'CAFE_OWNER' | 'CAFE_STAFF'; permissions: string[] };
      rawBody?: Buffer;
    }
  }
}

/** Customers and business users keep separate cookies so both can be signed in on one device. */
export type Audience = 'business' | 'customer';
export const cookieNames = (a: Audience) =>
  a === 'customer' ? { access: 'lb_ca', refresh: 'lb_cr', marker: 'lb_cs' } : { access: 'lb_a', refresh: 'lb_r', marker: 'lb_s' };

export function authenticate(audience: Audience): RequestHandler {
  return async (req, _res, next) => {
    const token = req.cookies?.[cookieNames(audience).access];
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
    let payload: { sub: string; sid: string };
    try {
      payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] }) as { sub: string; sid: string };
    } catch {
      throw new AppError(401, 'UNAUTHENTICATED', 'Your session expired. Please sign in again.');
    }
    const [session, user] = await Promise.all([Session.exists({ _id: payload.sid }), User.findById(payload.sub)]);
    if (!session || !user || user.status !== 'active') throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
    req.user = { id: user.id, role: user.role as Role, sid: payload.sid, name: user.name ?? '' };
    next();
  };
}

export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw new AppError(403, 'FORBIDDEN', 'You do not have access to this area');
    next();
  };

/** The browser may name a cafe, but it is only honoured with an active membership. */
export const loadCafe: RequestHandler = async (req, _res, next) => {
  const requested = req.get('x-cafe-id');
  if (requested && !mongoose.isValidObjectId(requested)) throw new AppError(400, 'VALIDATION', 'Invalid cafe id');
  const member = await CafeMember.findOne({
    userId: req.user!.id,
    status: 'active',
    ...(requested ? { cafeId: requested } : {}),
  }).sort({ createdAt: 1 });
  if (!member) throw new AppError(403, 'FORBIDDEN', 'You are not a member of this cafe');
  const cafe = await Cafe.findById(member.cafeId);
  if (!cafe) throw new AppError(403, 'FORBIDDEN', 'You are not a member of this cafe');
  if (cafe.status === 'suspended') throw new AppError(403, 'CAFE_SUSPENDED', 'This cafe account is suspended. Contact LoyalBrew support.');
  req.cafe = cafe;
  req.member = { role: member.role as 'CAFE_OWNER' | 'CAFE_STAFF', permissions: member.permissions };
  next();
};

export const can = (req: Request, permission: Permission) =>
  req.member?.role === 'CAFE_OWNER' || Boolean(req.member?.permissions.includes(permission));

export const requirePermission =
  (...any: Permission[]): RequestHandler =>
  (req, _res, next) => {
    if (!any.some((p) => can(req, p))) throw new AppError(403, 'FORBIDDEN', 'Your account does not have permission for this');
    next();
  };

export const ownerOnly: RequestHandler = (req, _res, next) => {
  if (req.member?.role !== 'CAFE_OWNER') throw new AppError(403, 'FORBIDDEN', 'Only the cafe owner can do this');
  next();
};

export function limiter(limit: number, minutes: number, extra: { byUser?: boolean; failuresOnly?: boolean } = {}) {
  return rateLimit({
    windowMs: minutes * 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => env.isTest,
    skipSuccessfulRequests: extra.failuresOnly ?? false,
    keyGenerator: (req: Request) =>
      extra.byUser && req.user ? `${req.user.id}:${req.path}` : ipKeyGenerator(req.ip ?? ''),
    handler: (_req, res) => {
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Please wait and try again.' } });
    },
  });
}

export async function audit(
  req: Request | null,
  action: string,
  data: { cafeId?: Id; actorId?: Id; target?: string; meta?: unknown } = {},
) {
  await AuditLog.create({
    action,
    cafeId: data.cafeId ?? req?.cafe?._id,
    actorId: data.actorId ?? req?.user?.id,
    target: data.target ?? '',
    meta: data.meta,
    ip: req?.ip ?? '',
  });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return void res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  }
  if (isDuplicate(err)) {
    return void res.status(409).json({ error: { code: 'DUPLICATE', message: 'That record already exists' } });
  }
  if (err instanceof mongoose.Error.VersionError) {
    return void res.status(409).json({ error: { code: 'CONFLICT', message: 'This was changed elsewhere. Reload and try again.' } });
  }
  const status = (err as { status?: number; statusCode?: number }).status;
  if (status && status >= 400 && status < 500) {
    return void res.status(status).json({ error: { code: 'BAD_REQUEST', message: 'The request could not be read' } });
  }
  if ((err as { name?: string }).name === 'MulterError') {
    return void res.status(400).json({ error: { code: 'BAD_UPLOAD', message: 'Image must be under 3 MB' } });
  }
  console.error(err);
  res.status(500).json({ error: { code: 'SERVER_ERROR', message: 'Something went wrong on our side' } });
}
