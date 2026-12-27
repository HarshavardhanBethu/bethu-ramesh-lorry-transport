import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const CATEGORIES = [
  'diesel', 'fastag', 'driver_salary', 'trip_allowance',
  'vehicle_maintenance', 'engine_repairs', 'tyre_replacement',
  'insurance', 'road_tax', 'permit', 'fitness_certificate',
  'puc', 'emi', 'emi_principal', 'depreciation',
  'accounting_adjustment', 'parking', 'food_allowance',
  'traffic_challans', 'other_expenses',
] as const;

const NON_OPERATING_CATS = new Set(['emi_principal', 'depreciation', 'accounting_adjustment']);

const expenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleId: z.coerce.number().int().positive().optional(),
  driverId: z.coerce.number().int().positive().optional().nullable(),
  category: z.enum(CATEGORIES),
  amount: z.coerce.number().min(0),
  paymentMethod: z
    .enum(['cash', 'upi', 'bank_transfer', 'fastag_wallet', 'fuel_card', 'cheque', 'other'])
    .default('cash'),
  description: z.string().trim().max(500).optional().nullable(),
  tripId: z.coerce.number().int().positive().optional().nullable(),
  receiptId: z.coerce.number().int().positive().optional().nullable(),
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'driver') {
      params.push(req.user!.driverId);
      conditions.push(`e.driver_id = $${params.length}`);
      // Drivers must not see company EMI/depreciation/salary accounting entries
      conditions.push(`e.category NOT IN ('driver_salary', 'emi', 'emi_principal', 'depreciation', 'accounting_adjustment')`);
    } else if (req.query.vehicleId) {
      params.push(Number(req.query.vehicleId));
      conditions.push(`e.vehicle_id = $${params.length}`);
    }

    if (req.query.category && req.query.category !== 'all') {
      params.push(String(req.query.category));
      conditions.push(`e.category = $${params.length}`);
    }
    if (req.query.startDate) {
      params.push(String(req.query.startDate).slice(0, 10));
      conditions.push(`e.expense_date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(String(req.query.endDate).slice(0, 10));
      conditions.push(`e.expense_date <= $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT e.*, v.registration_number AS vehicle_reg, v.label AS vehicle_label,
              d.full_name AS driver_name, t.trip_code, u.full_name AS entered_by_name
       FROM expenses e
       JOIN vehicles v ON v.id = e.vehicle_id
       LEFT JOIN drivers d ON d.id = e.driver_id
       LEFT JOIN trips t ON t.id = e.trip_id
       LEFT JOIN users u ON u.id = e.entered_by
       ${where}
       ORDER BY e.expense_date DESC, e.id DESC`,
      params
    );
    res.json({ expenses: r.rows });
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const d = expenseSchema.parse(req.body);

    if (
      req.user!.role === 'driver' &&
      ['driver_salary', 'emi', 'emi_principal', 'depreciation', 'accounting_adjustment'].includes(d.category)
    ) {
      throw new HttpError(403, 'Forbidden: Drivers cannot submit this expense category');
    }

    const vehicleId = req.user!.role === 'driver' ? req.user!.vehicleId : d.vehicleId;
    const driverId = req.user!.role === 'driver' ? req.user!.driverId : d.driverId ?? null;
    if (!vehicleId) throw new HttpError(400, 'Vehicle is required');

    const isOperating = !NON_OPERATING_CATS.has(d.category);

    const r = await query(
      `INSERT INTO expenses (
        expense_date, vehicle_id, driver_id, category, amount,
        payment_method, description, trip_id, receipt_id, is_operating, entered_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        d.expenseDate,
        vehicleId,
        driverId,
        d.category,
        d.amount,
        d.paymentMethod,
        d.description || null,
        d.tripId || null,
        d.receiptId || null,
        isOperating,
        req.user!.id,
      ]
    );
    await logAudit({
      req,
      action: 'CREATE_EXPENSE',
      entityType: 'expense',
      entityId: r.rows[0].id,
      summary: `Logged ${d.category} expense of ₹${d.amount}`,
    });
    emitRealtimeEvent({
      type: 'expense:changed',
      entityId: r.rows[0].id,
      driverId,
      vehicleId,
      summary: `${d.category} ₹${d.amount}`,
    });
    res.status(201).json({ expense: r.rows[0] });
  })
);

router.patch(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = expenseSchema.partial().parse(req.body);
    const exRes = await query(`SELECT * FROM expenses WHERE id = $1`, [id]);
    const ex = exRes.rows[0];
    if (!ex) throw new HttpError(404, 'Expense not found');

    const cat = d.category ?? ex.category;
    const isOperating = !NON_OPERATING_CATS.has(cat);

    const r = await query(
      `UPDATE expenses SET
         expense_date = $1, vehicle_id = $2, driver_id = $3, category = $4,
         amount = $5, payment_method = $6, description = $7, trip_id = $8,
         receipt_id = $9, is_operating = $10, updated_at = NOW()
       WHERE id = $11 RETURNING *`,
      [
        d.expenseDate ?? ex.expense_date,
        d.vehicleId ?? ex.vehicle_id,
        d.driverId !== undefined ? d.driverId : ex.driver_id,
        cat,
        d.amount ?? ex.amount,
        d.paymentMethod ?? ex.payment_method,
        d.description !== undefined ? d.description : ex.description,
        d.tripId !== undefined ? d.tripId : ex.trip_id,
        d.receiptId !== undefined ? d.receiptId : ex.receipt_id,
        isOperating,
        id,
      ]
    );
    await logAudit({
      req,
      action: 'UPDATE_EXPENSE',
      entityType: 'expense',
      entityId: id,
      summary: `Updated expense #${id} (${cat}, ₹${r.rows[0].amount})`,
    });
    res.json({ expense: r.rows[0] });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM expenses WHERE id = $1 RETURNING id, category, amount`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Expense not found');
    await logAudit({
      req,
      action: 'DELETE_EXPENSE',
      entityType: 'expense',
      entityId: id,
      summary: `Deleted expense #${id} (${r.rows[0].category}, ₹${r.rows[0].amount})`,
    });
    res.json({ message: 'Deleted' });
  })
);

export default router;
