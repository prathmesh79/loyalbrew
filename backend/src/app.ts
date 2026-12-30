import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { errorHandler, limiter } from './middleware/index.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { cafeRouter } from './routes/cafe.js';
import { loyaltyRouter } from './routes/loyalty.js';
import { publicRouter } from './routes/public.js';
import { AppError } from './utils/core.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy) app.set('trust proxy', env.trustProxy);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'", 'https://checkout.razorpay.com'],
          'img-src': ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
          'style-src': ["'self'", "'unsafe-inline'"],
          'connect-src': ["'self'", 'https://*.razorpay.com'],
          'frame-src': ['https://*.razorpay.com'],
          'upgrade-insecure-requests': env.appUrl.startsWith('https') ? [] : null,
        },
      },
    }),
  );
  app.use('/api', cors({ origin: env.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '200kb', verify: (req, _res, buf) => void ((req as express.Request).rawBody = buf) }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    const up = mongoose.connection.readyState === 1;
    res.status(up ? 200 : 503).json({ ok: up });
  });

  // Cross-site request forgery defence in addition to SameSite=Strict cookies.
  app.use('/api', (req, _res, next) => {
    const origin = req.get('origin');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && !env.corsOrigins.includes(origin)) {
      throw new AppError(403, 'BAD_ORIGIN', 'Request origin is not allowed');
    }
    next();
  });
  app.use('/api', limiter(600, 1), (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/cafe', cafeRouter);
  app.use('/api/loyalty', loyaltyRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', () => {
    throw new AppError(404, 'NOT_FOUND', 'Unknown endpoint');
  });

  app.use('/uploads', express.static(env.uploadsDir, { fallthrough: false, maxAge: '7d' }));
  if (fs.existsSync(env.frontendDist)) {
    app.use(express.static(env.frontendDist, { index: false }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || path.extname(req.path)) return next();
      res.sendFile(path.join(env.frontendDist, 'index.html'));
    });
  }
  app.use(errorHandler);
  return app;
}
