import fs from 'node:fs/promises';
import path from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { AppError, hmac, randomToken, safeEqual } from '../utils/core.js';

/** Captured only when NODE_ENV=test so tests can read codes and links. */
export const outbox: { to: string; body: string }[] = [];

/* ---------- SMS ---------- */
export async function sendOtpSms(phone: string, code: string) {
  const text = `${code} is your LoyalBrew login code. It expires in 5 minutes.`;
  if (env.isTest) return void outbox.push({ to: phone, body: code });
  if (env.smsProvider === 'console') {
    console.log(`\n[sms:console] To ${phone}: ${text}\n`);
    return;
  }
  let response: Response;
  if (env.smsProvider === 'msg91') {
    if (!env.msg91.authKey || !env.msg91.templateId) throw new AppError(503, 'SMS_UNCONFIGURED', 'SMS delivery is not configured');
    response = await fetch('https://control.msg91.com/api/v5/flow', {
      method: 'POST',
      headers: { authkey: env.msg91.authKey, 'content-type': 'application/json' },
      body: JSON.stringify({ template_id: env.msg91.templateId, recipients: [{ mobiles: phone.slice(1), otp: code }] }),
    });
  } else {
    const { sid, token, from } = env.twilio;
    if (!sid || !token || !from) throw new AppError(503, 'SMS_UNCONFIGURED', 'SMS delivery is not configured');
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      body: new URLSearchParams({ To: phone, From: from, Body: text }),
    });
  }
  const body = await response.text();
  if (!response.ok || /"type"\s*:\s*"error"/.test(body)) {
    console.error('SMS provider error', response.status);
    throw new AppError(502, 'SMS_FAILED', 'We could not send the code. Try again shortly.');
  }
}

/* ---------- Mail ---------- */
export const mailConfigured = () => Boolean(env.smtpUrl);
export async function sendMail(to: string, subject: string, text: string) {
  if (env.isTest) return void outbox.push({ to, body: text });
  if (!env.smtpUrl) {
    if (!env.isProd) console.log(`\n[mail:console] To ${to}: ${subject}\n${text}\n`);
    else console.error('SMTP_URL is not configured; email was not sent');
    return;
  }
  await nodemailer.createTransport(env.smtpUrl).sendMail({ from: env.mailFrom, to, subject, text });
}

/* ---------- Image storage ---------- */
function imageType(b: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export const cloudinaryConfigured = () =>
  Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);

export async function storeImage(cafeId: string, buffer: Buffer): Promise<string> {
  const ext = imageType(buffer);
  if (!ext) throw new AppError(400, 'BAD_IMAGE', 'Upload a JPG, PNG or WebP image');
  if (cloudinaryConfigured()) {
    cloudinary.config({
      cloud_name: env.cloudinary.cloudName,
      api_key: env.cloudinary.apiKey,
      api_secret: env.cloudinary.apiSecret,
      secure: true,
    });
    const result = await new Promise<{ secure_url: string }>((resolve, reject) => {
      cloudinary.uploader
        .upload_stream(
          { folder: `loyalbrew/${cafeId}`, resource_type: 'image', transformation: [{ width: 1200, height: 1200, crop: 'limit' }] },
          (error, res) => (error || !res ? reject(error) : resolve(res)),
        )
        .end(buffer);
    });
    return result.secure_url;
  }
  if (env.isProd) throw new AppError(503, 'UPLOADS_UNCONFIGURED', 'Image uploads need Cloudinary to be configured');
  const dir = path.join(env.uploadsDir, cafeId);
  await fs.mkdir(dir, { recursive: true });
  const name = `${randomToken(12)}.${ext}`;
  await fs.writeFile(path.join(dir, name), buffer);
  return `/uploads/${cafeId}/${name}`;
}

/* ---------- Razorpay (subscription billing) ---------- */
export const razorpayConfigured = () => Boolean(env.razorpay.keyId && env.razorpay.keySecret);

export async function createRazorpayOrder(amount: number, receipt: string): Promise<string> {
  const response = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      authorization: `Basic ${Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64')}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ amount, currency: 'INR', receipt }),
  });
  if (!response.ok) throw new AppError(502, 'GATEWAY_ERROR', 'The payment gateway rejected the request');
  return ((await response.json()) as { id: string }).id;
}

export const verifyRazorpaySignature = (orderId: string, paymentId: string, signature: string) =>
  razorpayConfigured() && safeEqual(hmac(`${orderId}|${paymentId}`, env.razorpay.keySecret), signature);

export const verifyRazorpayWebhook = (raw: Buffer, signature: string) =>
  Boolean(env.razorpay.webhookSecret) && safeEqual(hmac(raw.toString('utf8'), env.razorpay.webhookSecret), signature);
