import type { Request, Response, NextFunction } from 'express';
import { Types } from 'mongoose';
import {
  ProviderModel,
  SessionModel,
  UserModel,
  WorkerModel,
  type ICustomer,
  type UserRole,
} from '../db/models';
import { sha256Hex } from '../security/crypto';

export const SESSION_COOKIE_NAME = 'nbp_session';

export interface AuthContext {
  userId: Types.ObjectId;
  role: UserRole;
  providerId: Types.ObjectId | null;
  workerId: Types.ObjectId | null;
  name: string;
  phone: string;
  sessionId: Types.ObjectId;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function setSessionCookie(res: Response, rawToken: string, expiresAt: Date): void {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    expires: expiresAt,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function validateMutationOrigin(req: Request): boolean {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '')
    .toString()
    .split(',')[0]
    .trim();
  const origin = req.headers.origin?.toString();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }
  const referer = req.headers.referer?.toString();
  if (referer && host) {
    try {
      const refererHost = new URL(referer).host;
      return refererHost === host;
    } catch {
      return false;
    }
  }
  // Allow non-browser test tools only if explicit XMLHttpRequest or matching host; fail closed for cross-site browser forms
  return !origin;
}

export async function authenticateRequest(req: Request): Promise<AuthContext | null> {
  const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (!rawToken || typeof rawToken !== 'string') return null;

  const tokenHash = sha256Hex(rawToken);
  const session = await SessionModel.findOne({
    tokenHash,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!session) return null;

  const user = await UserModel.findById(session.userId).lean();
  if (!user || !user.isActive) return null;

  if (user.role === 'PROVIDER_ADMIN' || user.role === 'WORKER') {
    if (!user.providerId) return null;
    const provider = await ProviderModel.findById(user.providerId).lean();
    if (!provider || provider.status !== 'ACTIVE') return null;
  }

  if (user.role === 'WORKER') {
    if (!user.workerId) return null;
    const worker = await WorkerModel.findOne({
      _id: user.workerId,
      providerId: user.providerId,
    }).lean();
    if (!worker || worker.status !== 'ACTIVE') return null;
  }

  return {
    userId: user._id,
    role: user.role,
    providerId: user.providerId,
    workerId: user.workerId,
    name: user.name,
    phone: user.phone,
    sessionId: session._id,
  };
}

export function requireAuth(allowedRoles?: UserRole[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!validateMutationOrigin(req)) {
        return res.status(403).json({ error: 'Cross-origin request rejected' });
      }
      const auth = await authenticateRequest(req);
      if (!auth) {
        return res.status(401).json({ error: 'Authentication required' });
      }
      if (allowedRoles && !allowedRoles.includes(auth.role)) {
        return res.status(403).json({ error: 'Forbidden for your role' });
      }
      req.auth = auth;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export async function canWorkerAccessCustomer(
  workerId: Types.ObjectId,
  providerId: Types.ObjectId,
  customer: Pick<ICustomer, 'providerId' | 'assignedWorkerIds'> & {
    areaId: Types.ObjectId | { _id: Types.ObjectId };
  }
): Promise<boolean> {
  if (String(customer.providerId) !== String(providerId)) {
    return false;
  }
  const isDirectlyAssigned = customer.assignedWorkerIds.some(
    (id) => String(id) === String(workerId)
  );
  if (isDirectlyAssigned) return true;

  const worker = await WorkerModel.findOne({
    _id: workerId,
    providerId,
    status: 'ACTIVE',
  }).lean();
  if (!worker) return false;

  const areaId =
    customer.areaId instanceof Types.ObjectId ? customer.areaId : customer.areaId._id;
  return worker.assignedAreaIds.some((id) => String(id) === String(areaId));
}
