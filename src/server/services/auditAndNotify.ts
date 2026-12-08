import { EventEmitter } from 'node:events';
import type { ClientSession, Types } from 'mongoose';
import { AuditLogModel, NotificationModel } from '../db/models';

const REDACTED_KEYS = new Set([
  'password',
  'passwordHash',
  'currentPassword',
  'newPassword',
  'token',
  'tokenHash',
  'portalToken',
  'portalTokenHash',
]);

function sanitizeAuditValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitizeAuditValue);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditValue(v);
      }
    }
    return out;
  }
  return value;
}

export async function recordAuditLog(params: {
  actorUserId: Types.ObjectId | string | null;
  actorRole: string;
  providerId?: Types.ObjectId | string | null;
  action: string;
  entityType: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  ipAddress?: string;
  userAgent?: string;
  session?: ClientSession;
}): Promise<void> {
  await AuditLogModel.create(
    [
      {
        actorUserId: params.actorUserId || null,
        actorRole: params.actorRole,
        providerId: params.providerId || null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId || '',
        before: sanitizeAuditValue(params.before ?? null),
        after: sanitizeAuditValue(params.after ?? null),
        ipAddress: params.ipAddress || '',
        userAgent: params.userAgent || '',
      },
    ],
    params.session ? { session: params.session } : undefined
  );
}

// In-process SSE notification emitter keyed by recipientUserId
export const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(200);

export async function createNotification(params: {
  recipientUserId?: Types.ObjectId | string | null;
  customerId?: Types.ObjectId | string | null;
  providerId?: Types.ObjectId | string | null;
  type: string;
  title: string;
  message: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  session?: ClientSession;
}) {
  const [doc] = await NotificationModel.create(
    [
      {
        recipientUserId: params.recipientUserId || null,
        customerId: params.customerId || null,
        providerId: params.providerId || null,
        type: params.type,
        title: params.title,
        message: params.message,
        relatedEntityType: params.relatedEntityType || '',
        relatedEntityId: params.relatedEntityId || '',
        isRead: false,
      },
    ],
    params.session ? { session: params.session } : undefined
  );

  if (params.recipientUserId) {
    notificationBus.emit(`user:${String(params.recipientUserId)}`, {
      id: String(doc._id),
      type: doc.type,
      title: doc.title,
      message: doc.message,
      relatedEntityType: doc.relatedEntityType,
      relatedEntityId: doc.relatedEntityId,
      isRead: false,
      createdAt: doc.createdAt,
    });
  }

  return doc;
}
