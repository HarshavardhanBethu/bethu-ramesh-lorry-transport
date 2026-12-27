import { Router } from 'express';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { clearDemoRecordsOnly } from '../utils/clearDemo.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const limit = Math.min(200, Number(req.query.limit || 100));
    const r = await query(
      `SELECT id, user_id, username, role, action, entity_type, entity_id, summary, metadata_json, ip_address, created_at
       FROM audit_logs
       ORDER BY created_at DESC, id DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ logs: r.rows });
  })
);

// Owner-only database backup export (JSON snapshot excluding password hashes)
router.get(
  '/backup',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const tables = [
      'vehicles', 'drivers', 'customers', 'trips', 'trip_receipts',
      'expenses', 'fastag_transactions', 'fuel_records', 'salary_records',
      'salary_payments', 'customer_payments', 'vehicle_documents',
      'maintenance_records', 'notifications',
    ];
    const snapshot: Record<string, unknown[]> = {};
    for (const table of tables) {
      const r = await query(`SELECT * FROM ${table}`);
      snapshot[table] = r.rows;
    }
    const users = await query(
      `SELECT id, username, email, full_name, role, phone, preferred_language, is_active, created_at FROM users`
    );
    snapshot.users = users.rows;

    await logAudit({
      req,
      action: 'EXPORT_BACKUP',
      entityType: 'system',
      summary: 'Owner exported full database backup snapshot (JSON)',
    });

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="BRLT_Backup_${stamp}.json"`);
    res.send(JSON.stringify({ exportedAt: new Date().toISOString(), snapshot }, null, 2));
  })
);

// Owner-only: safely clear only DEMO sample records and keep real data + accounts + lorries
router.post(
  '/clear-demo',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const result = await clearDemoRecordsOnly();
    await logAudit({
      req,
      action: 'CLEAR_DEMO_DATA',
      entityType: 'system',
      summary: 'Cleared DEMO sample records; kept real records, accounts, TS25T2139 & TS20T2889',
      metadata: result as unknown as Record<string, unknown>,
    });
    emitRealtimeEvent({ type: 'system:mode', summary: 'Demo data cleared' });
    res.json({ message: 'Demo records cleared. Live mode active.', result });
  })
);

export default router;
