import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import authRoutes from './routes/authRoutes';
import superAdminRoutes from './routes/superAdminRoutes';
import providerRoutes from './routes/providerRoutes';
import workerRoutes from './routes/workerRoutes';
import publicPortalRoutes from './routes/publicPortalRoutes';
import notificationRoutes from './routes/notificationRoutes';

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      frameguard: false,
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  app.use('/api/auth', authRoutes);
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api/provider', providerRoutes);
  app.use('/api/worker', workerRoutes);
  app.use('/api/public/customer', publicPortalRoutes);
  app.use('/api/notifications', notificationRoutes);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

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

  return app;
}
