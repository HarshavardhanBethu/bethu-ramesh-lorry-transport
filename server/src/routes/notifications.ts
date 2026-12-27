import { Router } from 'express';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { scanExpiryAndMaintenanceAlerts } from '../utils/notify.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const r =
      req.user!.role === 'owner'
        ? await query(
            `SELECT * FROM notifications ORDER BY is_read ASC, created_at DESC LIMIT 80`
          )
        : await query(
            `SELECT * FROM notifications WHERE recipient_user_id = $1 ORDER BY is_read ASC, created_at DESC LIMIT 40`,
            [req.user!.id]
          );
    const unreadCount = r.rows.filter((n) => !n.is_read).length;
    res.json({ notifications: r.rows, unreadCount });
  })
);

router.post(
  '/scan',
  requireAuth,
  requireOwner,
  asyncHandler(async (_req, res) => {
    const scanned = await scanExpiryAndMaintenanceAlerts();
    res.json({ scanned });
  })
);

router.patch(
  '/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    await query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE id = $1 ${req.user!.role === 'driver' ? 'AND recipient_user_id = $2' : ''}`,
      req.user!.role === 'driver' ? [id, req.user!.id] : [id]
    );
    res.json({ message: 'Marked read' });
  })
);

router.post(
  '/read-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user!.role === 'owner') {
      await query(`UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE is_read = FALSE`);
    } else {
      await query(
        `UPDATE notifications SET is_read = TRUE, read_at = NOW() WHERE recipient_user_id = $1 AND is_read = FALSE`,
        [req.user!.id]
      );
    }
    res.json({ message: 'All marked read' });
  })
);

export default router;
