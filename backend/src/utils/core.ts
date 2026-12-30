import crypto from 'node:crypto';
import type { Request } from 'express';
import type { Types } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';

export type Id = string | Types.ObjectId;

export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const notFound = (what = 'Record') => new AppError(404, 'NOT_FOUND', `${what} not found`);

export const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');
export const hmac = (value: string, key = env.otpSecret) => crypto.createHmac('sha256', key).update(value).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sixDigits = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
export function randomCode(length: number) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
}
export function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    const first = details[0];
    throw new AppError(400, 'VALIDATION', first ? `${first.field || 'Input'}: ${first.message}` : 'Invalid input', details);
  }
  return result.data;
}

export const zId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const zPaise = z.number().int().min(0).max(100_000_000);
export const zEmail = z.string().trim().toLowerCase().pipe(z.email()).pipe(z.string().max(120));
export const zPassword = z.string().min(8, 'Use at least 8 characters').max(72);
export const zPhone = z
  .string()
  .transform((v) => v.replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$)|0)/, ''))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'))
  .transform((v) => `+91${v}`);
export const zText = (max = 120) => z.string().trim().min(1, 'Required').max(max);
export const zImageUrl = z
  .string()
  .max(500)
  .refine((v) => v === '' || v.startsWith('/uploads/') || v.startsWith('/images/') || v.startsWith('https://res.cloudinary.com/'), 'Upload the image first');

export const idParam = (req: Request, name = 'id') => parse(zId, req.params[name]);

/* India has no daylight saving, so a fixed offset is exact. */
const IST = 5.5 * 3600_000;
export const DAY = 86_400_000;
export const istDate = (date = new Date()) => new Date(date.getTime() + IST).toISOString().slice(0, 10);
export const istStart = (ymd: string) => new Date(Date.parse(`${ymd}T00:00:00.000Z`) - IST);

export function dateRange(query: unknown, defaultDays = 30) {
  const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  const q = parse(z.object({ from: zDate.optional(), to: zDate.optional() }), query);
  const to = q.to ?? istDate();
  const from = q.from ?? istDate(new Date(istStart(to).getTime() - (defaultDays - 1) * DAY));
  const start = istStart(from);
  const end = new Date(istStart(to).getTime() + DAY);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end || end.getTime() - start.getTime() > 732 * DAY) {
    throw new AppError(400, 'BAD_RANGE', 'Choose a valid date range of up to two years');
  }
  return { from, to, start, end };
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const maskPhone = (p?: string | null) => (p ? `${p.slice(0, 3)} ••••• ${p.slice(-4)}` : '');
export const slugify = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'cafe';
export const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000;
