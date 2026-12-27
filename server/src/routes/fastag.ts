import { Router } from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { normalizeDateInput, parseCsvText } from '../utils/csvExcel.js';
import { resolveDateRange } from '../utils/dateFilter.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();
const stmtUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const fastagSchema = z.object({
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleId: z.coerce.number().int().positive().optional(),
  driverId: z.coerce.number().int().positive().optional().nullable(),
  tollPlazaName: z.string().trim().min(1).max(180),
  route: z.string().trim().max(200).optional().nullable(),
  amount: z.coerce.number().min(0),
  transactionId: z.string().trim().max(120).optional().nullable(),
  tripId: z.coerce.number().int().positive().optional().nullable(),
  receiptId: z.coerce.number().int().positive().optional().nullable(),
  reconciliationStatus: z.enum(['unreconciled', 'matched', 'discrepancy']).optional(),
  notes: z.string().trim().max(600).optional().nullable(),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'driver') {
      params.push(req.user!.driverId);
      conditions.push(`f.driver_id = $${params.length}`);
    } else if (req.query.vehicleId) {
      params.push(Number(req.query.vehicleId));
      conditions.push(`f.vehicle_id = $${params.length}`);
    }

    if (req.query.startDate) {
      params.push(String(req.query.startDate).slice(0, 10));
      conditions.push(`f.transaction_date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(String(req.query.endDate).slice(0, 10));
      conditions.push(`f.transaction_date <= $${params.length}`);
    }
    if (req.query.status && req.query.status !== 'all') {
      params.push(String(req.query.status));
      conditions.push(`f.reconciliation_status = $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(f.toll_plaza_name ILIKE ${p} OR COALESCE(f.route,'') ILIKE ${p} OR COALESCE(f.transaction_id,'') ILIKE ${p} OR v.registration_number ILIKE ${p})`
      );
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT f.*,
              v.registration_number AS vehicle_reg, v.label AS vehicle_label,
              d.full_name AS driver_name,
              t.trip_code
       FROM fastag_transactions f
       JOIN vehicles v ON v.id = f.vehicle_id
       LEFT JOIN drivers d ON d.id = f.driver_id
       LEFT JOIN trips t ON t.id = f.trip_id
       ${where}
       ORDER BY f.transaction_date DESC, f.id DESC`,
      params
    );
    res.json({ transactions: r.rows });
  })
);

router.get(
  '/summary',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const range = resolveDateRange(req.query as Record<string, unknown>);
    const totals = await query<{
      total: string;
      lorry1: string;
      lorry2: string;
      daily_avg: string;
      tx_count: string;
      unreconciled_count: string;
    }>(
      `SELECT
         COALESCE(SUM(f.amount), 0)::float8 AS total,
         COALESCE(SUM(CASE WHEN v.registration_number = 'TS25T2139' THEN f.amount ELSE 0 END), 0)::float8 AS lorry1,
         COALESCE(SUM(CASE WHEN v.registration_number = 'TS20T2889' THEN f.amount ELSE 0 END), 0)::float8 AS lorry2,
         COALESCE(COUNT(*), 0)::int AS tx_count,
         COALESCE(SUM(CASE WHEN f.reconciliation_status = 'unreconciled' THEN 1 ELSE 0 END), 0)::int AS unreconciled_count
       FROM fastag_transactions f
       JOIN vehicles v ON v.id = f.vehicle_id
       WHERE f.transaction_date BETWEEN $1 AND $2`,
      [range.startDate, range.endDate]
    );

    const todayRes = await query<{ amt: number }>(
      `SELECT COALESCE(SUM(amount),0)::float8 AS amt FROM fastag_transactions WHERE transaction_date = CURRENT_DATE`
    );
    const monthRes = await query<{ amt: number }>(
      `SELECT COALESCE(SUM(amount),0)::float8 AS amt FROM fastag_transactions WHERE DATE_TRUNC('month', transaction_date) = DATE_TRUNC('month', CURRENT_DATE)`
    );
    const yearRes = await query<{ amt: number }>(
      `SELECT COALESCE(SUM(amount),0)::float8 AS amt FROM fastag_transactions WHERE DATE_TRUNC('year', transaction_date) = DATE_TRUNC('year', CURRENT_DATE)`
    );
    const byVehicle = await query(
      `SELECT v.registration_number, v.label, COALESCE(SUM(f.amount),0)::float8 AS total, COUNT(f.id)::int AS count
       FROM vehicles v
       LEFT JOIN fastag_transactions f ON f.vehicle_id = v.id AND f.transaction_date BETWEEN $1 AND $2
       GROUP BY v.id, v.registration_number, v.label
       ORDER BY v.id ASC`,
      [range.startDate, range.endDate]
    );

    res.json({
      range,
      summary: {
        ...totals.rows[0],
        dailySpending: todayRes.rows[0]?.amt || 0,
        monthlySpending: monthRes.rows[0]?.amt || 0,
        yearlySpending: yearRes.rows[0]?.amt || 0,
      },
      byVehicle: byVehicle.rows,
      integrationNote: 'Manual entry & CSV/Excel statement reconciliation (no live provider API configured).',
    });
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const d = fastagSchema.parse(req.body);
    const vehicleId = req.user!.role === 'driver' ? req.user!.vehicleId : d.vehicleId;
    const driverId = req.user!.role === 'driver' ? req.user!.driverId : d.driverId ?? null;
    if (!vehicleId) throw new HttpError(400, 'Vehicle is required');

    const status = d.tripId ? d.reconciliationStatus || 'matched' : d.reconciliationStatus || 'unreconciled';
    const r = await query(
      `INSERT INTO fastag_transactions (
        transaction_date, vehicle_id, driver_id, toll_plaza_name, route,
        amount, transaction_id, trip_id, receipt_id, reconciliation_status, notes, entered_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      RETURNING *`,
      [
        d.transactionDate,
        vehicleId,
        driverId,
        d.tollPlazaName,
        d.route || null,
        d.amount,
        d.transactionId || null,
        d.tripId || null,
        d.receiptId || null,
        status,
        d.notes || null,
        req.user!.id,
      ]
    );
    await logAudit({
      req,
      action: 'CREATE_FASTAG',
      entityType: 'fastag_transaction',
      entityId: r.rows[0].id,
      summary: `Recorded FASTag toll ₹${d.amount} at ${d.tollPlazaName}`,
    });
    emitRealtimeEvent({
      type: 'fastag:changed',
      entityId: r.rows[0].id,
      driverId,
      vehicleId,
      summary: `FASTag ₹${d.amount} at ${d.tollPlazaName}`,
    });
    res.status(201).json({ transaction: r.rows[0] });
  })
);

// CSV / Excel Statement Import & Reconciliation with Trips
router.post(
  '/import',
  requireAuth,
  requireOwner,
  stmtUpload.single('file'),
  asyncHandler(async (req, res) => {
    const file = req.file;
    if (!file) throw new HttpError(400, 'Upload a CSV or Excel (.xlsx) FASTag statement file');

    const ext = file.originalname.toLowerCase();
    let rawRows: Record<string, string>[] = [];

    if (ext.endsWith('.csv')) {
      rawRows = parseCsvText(file.buffer.toString('utf-8'));
    } else if (ext.endsWith('.xlsx')) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(file.buffer as any);
      const ws = wb.worksheets[0];
      if (!ws) throw new HttpError(400, 'Excel workbook contains no sheets');
      const headers: string[] = [];
      ws.getRow(1).eachCell((cell, colNumber) => {
        headers[colNumber] = String(cell.value ?? '').trim().toLowerCase();
      });
      ws.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const obj: Record<string, string> = {};
        row.eachCell((cell, colNumber) => {
          const h = headers[colNumber];
          if (!h) return;
          const v = cell.value;
          obj[h] =
            v instanceof Date
              ? v.toISOString().slice(0, 10)
              : typeof v === 'object' && v !== null && 'result' in v
              ? String((v as any).result ?? '')
              : String(v ?? '').trim();
        });
        if (Object.values(obj).some((v) => v !== '')) rawRows.push(obj);
      });
    } else {
      throw new HttpError(400, 'Only .csv and .xlsx files are supported');
    }

    const vehiclesRes = await query<{ id: number; registration_number: string; assigned_driver_id: number | null }>(
      `SELECT id, registration_number, assigned_driver_id FROM vehicles`
    );
    const vehicleMap = new Map(vehiclesRes.rows.map((v) => [v.registration_number.replace(/\s+/g, '').toUpperCase(), v]));
    const batchId = `IMP-${Date.now()}`;
    let imported = 0;
    let skipped = 0;
    let matched = 0;
    const errors: string[] = [];

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const dateRaw =
        row['date'] || row['transaction_date'] || row['transaction date'] || row['txn date'] || '';
      const regRaw =
        row['vehicle'] || row['lorry'] || row['lorry number'] || row['registration'] || row['vehicle number'] || '';
      const plaza =
        row['toll plaza'] || row['toll_plaza_name'] || row['plaza'] || row['toll plaza name'] || row['location'] || '';
      const amtRaw = row['amount'] || row['transaction amount'] || row['debit'] || row['fare'] || '';
      const txId = row['transaction id'] || row['transaction_id'] || row['txn id'] || row['ref'] || null;
      const route = row['route'] || row['lane'] || null;

      const date = normalizeDateInput(dateRaw);
      const amount = Number(String(amtRaw).replace(/[^0-9.-]/g, ''));
      const veh = vehicleMap.get(regRaw.replace(/\s+/g, '').toUpperCase());

      if (!date || !plaza || !Number.isFinite(amount) || amount < 0 || !veh) {
        skipped++;
        errors.push(`Row ${i + 2}: Missing/invalid date, vehicle (${regRaw}), plaza, or amount`);
        continue;
      }

      // Attempt automatic trip reconciliation by vehicle & closest trip date within ±2 days
      const tripMatch = await query<{ id: number }>(
        `SELECT id FROM trips
         WHERE vehicle_id = $1
           AND trip_date BETWEEN ($2::date - INTERVAL '2 days') AND ($2::date + INTERVAL '2 days')
         ORDER BY ABS(trip_date - $2::date) ASC LIMIT 1`,
        [veh.id, date]
      );
      const tripId = tripMatch.rows[0]?.id ?? null;
      const recStatus = tripId ? 'matched' : 'unreconciled';
      if (tripId) matched++;

      const ins = await query(
        `INSERT INTO fastag_transactions
          (transaction_date, vehicle_id, driver_id, toll_plaza_name, route, amount, transaction_id, trip_id, reconciliation_status, import_batch, notes, entered_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Imported via statement upload',$11)
         ON CONFLICT (transaction_id) DO NOTHING`,
        [date, veh.id, veh.assigned_driver_id, plaza, route, amount, txId || null, tripId, recStatus, batchId, req.user!.id]
      );
      if (ins.rowCount > 0) imported++;
      else skipped++;
    }

    await logAudit({
      req,
      action: 'IMPORT_FASTAG',
      entityType: 'fastag_transaction',
      summary: `Imported ${imported} FASTag transactions (${matched} auto-matched to trips, ${skipped} skipped)`,
      metadata: { batchId, imported, matched, skipped, filename: file.originalname },
    });

    res.json({ batchId, totalRows: rawRows.length, imported, matched, skipped, errors: errors.slice(0, 15) });
  })
);

router.patch(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = fastagSchema.partial().parse(req.body);
    const exRes = await query(`SELECT * FROM fastag_transactions WHERE id = $1`, [id]);
    const ex = exRes.rows[0];
    if (!ex) throw new HttpError(404, 'FASTag transaction not found');

    const r = await query(
      `UPDATE fastag_transactions SET
         transaction_date = $1,
         vehicle_id = $2,
         driver_id = $3,
         toll_plaza_name = $4,
         route = $5,
         amount = $6,
         transaction_id = $7,
         trip_id = $8,
         reconciliation_status = $9,
         notes = $10,
         updated_at = NOW()
       WHERE id = $11 RETURNING *`,
      [
        d.transactionDate ?? ex.transaction_date,
        d.vehicleId ?? ex.vehicle_id,
        d.driverId !== undefined ? d.driverId : ex.driver_id,
        d.tollPlazaName ?? ex.toll_plaza_name,
        d.route !== undefined ? d.route : ex.route,
        d.amount ?? ex.amount,
        d.transactionId !== undefined ? d.transactionId : ex.transaction_id,
        d.tripId !== undefined ? d.tripId : ex.trip_id,
        d.reconciliationStatus ?? ex.reconciliation_status,
        d.notes !== undefined ? d.notes : ex.notes,
        id,
      ]
    );
    await logAudit({
      req,
      action: 'UPDATE_FASTAG',
      entityType: 'fastag_transaction',
      entityId: id,
      summary: `Updated FASTag transaction #${id} (${r.rows[0].reconciliation_status})`,
    });
    res.json({ transaction: r.rows[0] });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM fastag_transactions WHERE id = $1 RETURNING id`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Transaction not found');
    await logAudit({
      req,
      action: 'DELETE_FASTAG',
      entityType: 'fastag_transaction',
      entityId: id,
      summary: `Deleted FASTag transaction #${id}`,
    });
    res.json({ message: 'Deleted' });
  })
);

export default router;
