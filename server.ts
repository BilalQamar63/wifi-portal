import 'dotenv/config';
import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { createServer as createViteServer } from 'vite';
import { connectToDatabase, disconnectDatabase } from './src/server/db/connect';
import authRoutes from './src/server/routes/authRoutes';
import superAdminRoutes from './src/server/routes/superAdminRoutes';
import providerRoutes from './src/server/routes/providerRoutes';
import workerRoutes from './src/server/routes/workerRoutes';
import publicPortalRoutes from './src/server/routes/publicPortalRoutes';
import notificationRoutes from './src/server/routes/notificationRoutes';
import { startMonthlyBillingScheduler } from './src/server/jobs/monthlyBillingJob';
import { UserModel } from './src/server/db/models';
import { hashPassword } from './src/server/security/crypto';
import { normalizePhone, isValidNormalizedPhone } from './src/lib/utils/phone';

const PORT = 3000;

async function ensureEnvSuperAdmin(): Promise<void> {
  const envPhone = process.env.SUPER_ADMIN_PHONE?.trim();
  const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (!envPhone || !envPass) return;

  const normalized = normalizePhone(envPhone);
  if (!isValidNormalizedPhone(normalized)) return;

  const existing = await UserModel.findOne({ role: 'SUPER_ADMIN' });
  const passwordHash = await hashPassword(envPass);
  if (!existing) {
    await UserModel.create({
      name: 'Platform Super Admin',
      phone: normalized,
      passwordHash,
      role: 'SUPER_ADMIN',
      isActive: true,
    });
  } else {
    existing.phone = normalized;
    existing.passwordHash = passwordHash;
    existing.isActive = true;
    await existing.save();
  }
}

async function bootstrap() {
  await connectToDatabase();
  await ensureEnvSuperAdmin();
  startMonthlyBillingScheduler();

  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow rendering inside AI Studio iframe preview
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // API routes
  app.use('/api/auth', authRoutes);
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api/provider', providerRoutes);
  app.use('/api/worker', workerRoutes);
  app.use('/api/public/customer', publicPortalRoutes);
  app.use('/api/notifications', notificationRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Centralized API error handler
  app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[API Error]', err);
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Uploaded screenshot exceeds 5 MB limit' });
    }
    const status = typeof err?.status === 'number' ? err.status : 500;
    const message =
      status < 500 ? err?.message || 'Request failed' : 'An internal server error occurred';
    return res.status(status).json({ error: message });
  });

  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] Listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = async () => {
    server.close();
    await disconnectDatabase().catch(() => undefined);
    process.exit(0);
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('[Bootstrap Error]', err);
  process.exit(1);
});
