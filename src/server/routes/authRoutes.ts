import { Router, type NextFunction, type Request, type Response } from 'express';
import { ProviderModel, SessionModel, UserModel, WorkerModel, type UserRole } from '../db/models';
import {
  authenticateRequest,
  clearSessionCookie,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
} from '../policies/authMiddleware';
import {
  generateSecureToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from '../security/crypto';
import { createRateLimiter } from '../security/rateLimit';
import {
  changePasswordSchema,
  initialSetupSchema,
  loginSchema,
} from '../../lib/validation/schemas';
import { recordAuditLog } from '../services/auditAndNotify';
import { seedSampleBusinessData } from '../services/seedService';

const router = Router();

const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 25,
  keyPrefix: 'login',
});

async function createSessionForUser(user: {
  _id: any;
  role: any;
  providerId: any;
  workerId: any;
}, ipAddress: string, userAgent: string) {
  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  await SessionModel.create({
    tokenHash,
    userId: user._id,
    role: user.role,
    providerId: user.providerId || null,
    workerId: user.workerId || null,
    expiresAt,
    ipAddress,
    userAgent,
  });

  return { rawToken, expiresAt };
}

router.get('/status', async (req, res, next) => {
  try {
    const adminExists = Boolean(await UserModel.exists({ role: 'SUPER_ADMIN' }));
    const auth = await authenticateRequest(req);
    let userPayload = null;

    if (auth) {
      let providerName: string | null = null;
      let providerLogo: string | null = null;
      if (auth.providerId) {
        const prov = await ProviderModel.findById(auth.providerId)
          .select('name status logo')
          .lean();
        providerName = prov?.name || null;
        providerLogo = prov?.logo || null;
      }
      userPayload = {
        id: String(auth.userId),
        name: auth.name,
        phone: auth.phone,
        role: auth.role,
        providerId: auth.providerId ? String(auth.providerId) : null,
        providerName,
        providerLogo,
        workerId: auth.workerId ? String(auth.workerId) : null,
      };
    }

    return res.json({
      initialized: adminExists,
      user: userPayload,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/setup', loginRateLimiter, async (req, res, next) => {
  try {
    const existingAdmin = await UserModel.exists({ role: 'SUPER_ADMIN' });
    if (existingAdmin) {
      return res.status(409).json({ error: 'Platform has already been initialized' });
    }

    const parsed = initialSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup data' });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const adminUser = await UserModel.create({
      name: parsed.data.name,
      phone: parsed.data.phone,
      passwordHash,
      role: 'SUPER_ADMIN',
      providerId: null,
      workerId: null,
      isActive: true,
      lastLoginAt: new Date(),
    });

    if (parsed.data.seedDemoData) {
      await seedSampleBusinessData(String(adminUser._id));
    }

    const { rawToken, expiresAt } = await createSessionForUser(
      adminUser,
      req.ip || '',
      req.headers['user-agent'] || ''
    );
    setSessionCookie(res, rawToken, expiresAt);

    await recordAuditLog({
      actorUserId: adminUser._id,
      actorRole: 'SUPER_ADMIN',
      action: 'INITIALIZE_PLATFORM',
      entityType: 'User',
      entityId: String(adminUser._id),
      after: { seedDemoData: parsed.data.seedDemoData },
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.status(201).json({
      user: {
        id: String(adminUser._id),
        name: adminUser.name,
        phone: adminUser.phone,
        role: adminUser.role,
        providerId: null,
        providerName: null,
        workerId: null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

async function handleLogin(
  req: Request,
  res: Response,
  next: NextFunction,
  allowedRoles: UserRole[]
) {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login input' });
    }

    const user = await UserModel.findOne({ phone: parsed.data.phone });
    if (!user) {
      return res.status(401).json({ error: 'Invalid phone number or password' });
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      return res.status(423).json({
        error: 'Account temporarily locked due to repeated failed attempts. Try again shortly.',
      });
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= 5) {
        user.lockedUntil = new Date(Date.now() + 10 * 60 * 1000);
        user.failedLoginAttempts = 0;
      }
      await user.save();
      return res.status(401).json({ error: 'Invalid phone number or password' });
    }

    if (!allowedRoles.includes(user.role)) {
      return res.status(403).json({ error: 'Use the sign-in page for your account type' });
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'Account is deactivated. Contact your administrator.' });
    }

    let providerName: string | null = null;
    let providerLogo: string | null = null;
    if (user.role === 'PROVIDER_ADMIN' || user.role === 'WORKER') {
      const provider = await ProviderModel.findById(user.providerId).lean();
      if (!provider || provider.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Provider account is suspended or inactive' });
      }
      providerName = provider.name;
      providerLogo = provider.logo || null;
    }

    if (user.role === 'WORKER') {
      const worker = await WorkerModel.findById(user.workerId).lean();
      if (!worker || worker.status !== 'ACTIVE') {
        return res.status(403).json({ error: 'Worker account is inactive' });
      }
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.lastLoginAt = new Date();
    await user.save();

    const { rawToken, expiresAt } = await createSessionForUser(
      user,
      req.ip || '',
      req.headers['user-agent'] || ''
    );
    setSessionCookie(res, rawToken, expiresAt);

    await recordAuditLog({
      actorUserId: user._id,
      actorRole: user.role,
      providerId: user.providerId,
      action: 'LOGIN',
      entityType: 'User',
      entityId: String(user._id),
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({
      user: {
        id: String(user._id),
        name: user.name,
        phone: user.phone,
        role: user.role,
        providerId: user.providerId ? String(user.providerId) : null,
        providerName,
        providerLogo,
        workerId: user.workerId ? String(user.workerId) : null,
      },
    });
  } catch (err) {
    return next(err);
  }
}

router.post('/login', loginRateLimiter, (req, res, next) =>
  handleLogin(req, res, next, ['PROVIDER_ADMIN', 'WORKER'])
);
router.post('/superadmin/login', loginRateLimiter, (req, res, next) =>
  handleLogin(req, res, next, ['SUPER_ADMIN'])
);

router.post('/logout', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (rawToken && typeof rawToken === 'string') {
      await SessionModel.deleteOne({ tokenHash: sha256Hex(rawToken) });
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth(), async (req, res, next) => {
  try {
    const auth = req.auth!;
    let providerName: string | null = null;
    let providerLogo: string | null = null;
    if (auth.providerId) {
      const prov = await ProviderModel.findById(auth.providerId).select('name logo').lean();
      providerName = prov?.name || null;
      providerLogo = prov?.logo || null;
    }
    return res.json({
      user: {
        id: String(auth.userId),
        name: auth.name,
        phone: auth.phone,
        role: auth.role,
        providerId: auth.providerId ? String(auth.providerId) : null,
        providerName,
        providerLogo,
        workerId: auth.workerId ? String(auth.workerId) : null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/change-password', requireAuth(), async (req, res, next) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid input' });
    }

    const auth = req.auth!;
    const user = await UserModel.findById(auth.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const valid = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
    if (!valid) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    user.passwordHash = await hashPassword(parsed.data.newPassword);
    await user.save();

    // Invalidate all other sessions for this user
    await SessionModel.deleteMany({
      userId: user._id,
      _id: { $ne: auth.sessionId },
    });

    await recordAuditLog({
      actorUserId: user._id,
      actorRole: user.role,
      providerId: user.providerId,
      action: 'CHANGE_PASSWORD',
      entityType: 'User',
      entityId: String(user._id),
      ipAddress: req.ip || '',
      userAgent: req.headers['user-agent'] || '',
    });

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

export default router;
