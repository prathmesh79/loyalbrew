import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const rootDir = path.resolve(here, '../../..');
if (process.env.NODE_ENV !== 'test') dotenv.config({ path: path.join(rootDir, '.env'), quiet: true });

const nodeEnv = process.env.NODE_ENV ?? 'development';
const isProd = nodeEnv === 'production';

function secret(name: string): string {
  const value = process.env[name];
  if (value && value.length >= 32) return value;
  if (isProd) throw new Error(`${name} must be set to at least 32 characters in production`);
  return `dev-only-${name}-not-for-production-use-000000`;
}

export const env = {
  nodeEnv,
  isProd,
  isTest: nodeEnv === 'test',
  port: Number(process.env.PORT ?? 4000),
  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27027/loyalbrew?replicaSet=rs0&directConnection=true',
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || process.env.APP_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, '')),
  trustProxy: Number(process.env.TRUST_PROXY ?? 0),
  jwtSecret: secret('JWT_SECRET'),
  otpSecret: secret('OTP_SECRET'),
  smsProvider: (process.env.SMS_PROVIDER || 'console') as 'console' | 'msg91' | 'twilio',
  msg91: { authKey: process.env.MSG91_AUTH_KEY ?? '', templateId: process.env.MSG91_TEMPLATE_ID ?? '' },
  twilio: {
    sid: process.env.TWILIO_ACCOUNT_SID ?? '',
    token: process.env.TWILIO_AUTH_TOKEN ?? '',
    from: process.env.TWILIO_FROM ?? '',
  },
  smtpUrl: process.env.SMTP_URL ?? '',
  mailFrom: process.env.MAIL_FROM || 'LoyalBrew <no-reply@loyalbrew.local>',
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME ?? '',
    apiKey: process.env.CLOUDINARY_API_KEY ?? '',
    apiSecret: process.env.CLOUDINARY_API_SECRET ?? '',
  },
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID ?? '',
    keySecret: process.env.RAZORPAY_KEY_SECRET ?? '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
  },
  uploadsDir: path.join(rootDir, 'uploads'),
  frontendDist: path.join(rootDir, 'frontend', 'dist'),
};

if (isProd) {
  for (const name of ['MONGODB_URI', 'APP_URL']) {
    if (!process.env[name]) throw new Error(`${name} must be set in production`);
  }
}
if (isProd && env.smsProvider === 'console') {
  throw new Error('SMS_PROVIDER=console is not allowed in production. Configure msg91 or twilio.');
}
