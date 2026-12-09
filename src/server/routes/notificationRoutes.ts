import { Router } from 'express';
import { NotificationModel, ProviderModel } from '../db/models';
import { requireAuth } from '../policies/authMiddleware';
import { notificationBus } from '../services/auditAndNotify';

const router = Router();

router.use(requireAuth());

router.get('/', async (req, res, next) => {
  try {
    const auth = req.auth!;
    const providerIds =
      auth.role === 'SUPER_ADMIN'
        ? await ProviderModel.find({ createdBySuperAdminId: auth.userId }).distinct('_id')
        : undefined;
    const baseFilter: Record<string, unknown> = {
      recipientUserId: auth.userId,
      ...(auth.role === 'SUPER_ADMIN'
        ? {
            providerId: { $in: providerIds },
            type: {
              $in: [
                'SETTLEMENT_PAYMENT_SUBMITTED',
                'PROVIDER_CREATED',
                'SETTLEMENT_INVOICE_CREATED',
              ],
            },
          }
        : {}),
    };

    const items = await NotificationModel.find(baseFilter)
      .sort({ createdAt: -1 })
      .limit(40)
      .lean();

    const unreadCount = await NotificationModel.countDocuments({
      ...baseFilter,
      isRead: false,
    });

    return res.json({
      unreadCount,
      notifications: items.map((n) => ({
        id: String(n._id),
        type: n.type,
        title: n.title,
        message: n.message,
        relatedEntityType: n.relatedEntityType,
        relatedEntityId: n.relatedEntityId,
        isRead: n.isRead,
        createdAt: n.createdAt,
      })),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/read', async (req, res, next) => {
  try {
    const auth = req.auth!;
    await NotificationModel.updateOne(
      { _id: req.params.id, recipientUserId: auth.userId },
      { $set: { isRead: true } }
    );
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/read-all', async (req, res, next) => {
  try {
    const auth = req.auth!;
    await NotificationModel.updateMany(
      { recipientUserId: auth.userId, isRead: false },
      { $set: { isRead: true } }
    );
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/stream', async (req, res) => {
  const auth = req.auth!;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const channel = `user:${String(auth.userId)}`;
  const onNotification = (payload: unknown) => {
    res.write(`event: notification\ndata: ${JSON.stringify(payload)}\n\n`);
  };

  notificationBus.on(channel, onNotification);
  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    notificationBus.off(channel, onNotification);
  });
});

export default router;
