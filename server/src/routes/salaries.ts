import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notify.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const salarySchema = z.object({
  driverId: z.coerce.number().int().positive(),
  salaryMonth: z.string().regex(/^\d{4}-\d{2}$/),
  fixedSalary: z.coerce.number().min(0),
  tripAllowances: z.coerce.number().min(0).default(0),
  incentives: z.coerce.number().min(0).default(0),
  deductions: z.coerce.number().min(0).default(0),
  notes: z.string().trim().max(500).optional().nullable(),
});

const paymentSchema = z.object({
  salaryRecordId: z.coerce.number().int().positive(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentType: z.enum(['advance', 'salary', 'incentive', 'allowance']),
  amount: z.coerce.number().positive(),
  paymentMethod: z.string().trim().max(30).default('upi'),
  referenceNumber: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

function computeSalaryTotals(rec: {
  fixedSalary: number;
  tripAllowances: number;
  incentives: number;
  deductions: number;
  advancePayments: number;
  amountPaid: number;
}) {
  // Formula: Total Salary = Fixed Salary + Trip Allowances + Incentives - Deductions
  const totalSalary = Math.max(
    0,
    Number((rec.fixedSalary + rec.tripAllowances + rec.incentives - rec.deductions).toFixed(2))
  );
  // Formula: Outstanding Balance = Total Salary - Advance Payments - Amount Paid
  const outstandingBalance = Math.max(
    0,
    Number((totalSalary - rec.advancePayments - rec.amountPaid).toFixed(2))
  );
  const status =
    outstandingBalance <= 0 && totalSalary > 0
      ? 'paid'
      : rec.advancePayments + rec.amountPaid > 0
      ? 'partial'
      : 'pending';
  return { totalSalary, outstandingBalance, status };
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    // Strict server-side RBAC: Drivers ONLY see their own salary records
    if (req.user!.role === 'driver') {
      params.push(req.user!.driverId);
      conditions.push(`s.driver_id = $${params.length}`);
    } else if (req.query.driverId) {
      params.push(Number(req.query.driverId));
      conditions.push(`s.driver_id = $${params.length}`);
    }
    if (req.query.month) {
      params.push(String(req.query.month).slice(0, 7));
      conditions.push(`s.salary_month = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT s.*, d.full_name AS driver_name, d.driver_code,
              v.registration_number AS vehicle_reg, v.label AS vehicle_label
       FROM salary_records s
       JOIN drivers d ON d.id = s.driver_id
       LEFT JOIN vehicles v ON v.id = s.vehicle_id
       ${where}
       ORDER BY s.salary_month DESC, s.driver_id ASC`,
      params
    );

    // Fetch payment history strictly scoped
    const recordIds = r.rows.map((row) => row.id);
    let payments: any[] = [];
    if (recordIds.length > 0) {
      const pRes = await query(
        `SELECT * FROM salary_payments WHERE salary_record_id = ANY($1::int[]) ORDER BY payment_date DESC, id DESC`,
        [recordIds]
      );
      payments = pRes.rows;
    }

    const enriched = r.rows.map((rec) => ({
      ...rec,
      payments: payments.filter((p) => p.salary_record_id === rec.id),
    }));

    res.json({ salaries: enriched });
  })
);

router.post(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const d = salarySchema.parse(req.body);
    const driverRes = await query<{ id: number; assigned_vehicle_id: number | null; full_name: string }>(
      `SELECT id, assigned_vehicle_id, full_name FROM drivers WHERE id = $1`,
      [d.driverId]
    );
    const driver = driverRes.rows[0];
    if (!driver) throw new HttpError(404, 'Driver not found');

    const exRes = await query(
      `SELECT * FROM salary_records WHERE driver_id = $1 AND salary_month = $2`,
      [d.driverId, d.salaryMonth]
    );
    const existingAdv = Number(exRes.rows[0]?.advance_payments || 0);
    const existingPaid = Number(exRes.rows[0]?.amount_paid || 0);

    const calc = computeSalaryTotals({
      fixedSalary: d.fixedSalary,
      tripAllowances: d.tripAllowances,
      incentives: d.incentives,
      deductions: d.deductions,
      advancePayments: existingAdv,
      amountPaid: existingPaid,
    });

    const r = await query(
      `INSERT INTO salary_records (
         driver_id, vehicle_id, salary_month, fixed_salary, trip_allowances,
         incentives, deductions, total_salary, advance_payments, amount_paid,
         outstanding_balance, status, notes
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (driver_id, salary_month) DO UPDATE SET
         fixed_salary = EXCLUDED.fixed_salary,
         trip_allowances = EXCLUDED.trip_allowances,
         incentives = EXCLUDED.incentives,
         deductions = EXCLUDED.deductions,
         total_salary = EXCLUDED.total_salary,
         outstanding_balance = EXCLUDED.outstanding_balance,
         status = EXCLUDED.status,
         notes = COALESCE(EXCLUDED.notes, salary_records.notes),
         updated_at = NOW()
       RETURNING *`,
      [
        d.driverId,
        driver.assigned_vehicle_id,
        d.salaryMonth,
        d.fixedSalary,
        d.tripAllowances,
        d.incentives,
        d.deductions,
        calc.totalSalary,
        existingAdv,
        existingPaid,
        calc.outstandingBalance,
        calc.status,
        d.notes || null,
      ]
    );

    await logAudit({
      req,
      action: 'UPSERT_SALARY',
      entityType: 'salary_record',
      entityId: r.rows[0].id,
      summary: `Set salary for ${driver.full_name} (${d.salaryMonth}): ₹${calc.totalSalary}`,
    });

    res.status(201).json({ salary: r.rows[0] });
  })
);

router.post(
  '/payments',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const d = paymentSchema.parse(req.body);

    const result = await withTransaction(async (tx) => {
      const srRes = await tx.query(`SELECT * FROM salary_records WHERE id = $1 FOR UPDATE`, [
        d.salaryRecordId,
      ]);
      const sr = srRes.rows[0];
      if (!sr) throw new HttpError(404, 'Salary record not found');

      const pRes = await tx.query(
        `INSERT INTO salary_payments (
           salary_record_id, driver_id, payment_date, payment_type,
           amount, payment_method, reference_number, notes, paid_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          sr.id,
          sr.driver_id,
          d.paymentDate,
          d.paymentType,
          d.amount,
          d.paymentMethod,
          d.referenceNumber || null,
          d.notes || null,
          req.user!.id,
        ]
      );

      const newAdv =
        Number(sr.advance_payments) + (d.paymentType === 'advance' ? d.amount : 0);
      const newPaid =
        Number(sr.amount_paid) + (d.paymentType !== 'advance' ? d.amount : 0);

      const calc = computeSalaryTotals({
        fixedSalary: Number(sr.fixed_salary),
        tripAllowances: Number(sr.trip_allowances),
        incentives: Number(sr.incentives),
        deductions: Number(sr.deductions),
        advancePayments: newAdv,
        amountPaid: newPaid,
      });

      const updatedSr = await tx.query(
        `UPDATE salary_records SET
           advance_payments = $1,
           amount_paid = $2,
           outstanding_balance = $3,
           status = $4,
           updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [newAdv, newPaid, calc.outstandingBalance, calc.status, sr.id]
      );

      return { payment: pRes.rows[0], salary: updatedSr.rows[0] };
    });

    const driverInfo = await query<{ user_id: number; full_name: string }>(
      `SELECT user_id, full_name FROM drivers WHERE id = $1`,
      [result.salary.driver_id]
    );
    const drv = driverInfo.rows[0];
    if (drv) {
      await createNotification({
        recipientUserId: drv.user_id,
        type: 'salary_payment',
        titleEn: `Salary Payment Recorded: ₹${d.amount.toLocaleString('en-IN')}`,
        titleTe: `జీతం చెల్లింపు నమోదైంది: ₹${d.amount.toLocaleString('en-IN')}`,
        messageEn: `${d.paymentType} payment of ₹${d.amount.toLocaleString('en-IN')} recorded for ${result.salary.salary_month}.`,
        messageTe: `${result.salary.salary_month} నెలకు ₹${d.amount.toLocaleString('en-IN')} (${d.paymentType}) చెల్లింపు నమోదైంది.`,
        severity: 'success',
        entityType: 'salary_record',
        entityId: result.salary.id,
      });
    }

    await logAudit({
      req,
      action: 'RECORD_SALARY_PAYMENT',
      entityType: 'salary_payment',
      entityId: result.payment.id,
      summary: `Recorded ${d.paymentType} payment of ₹${d.amount} for ${drv?.full_name || 'driver'}`,
    });

    emitRealtimeEvent({
      type: 'salary:changed',
      entityId: result.salary.id,
      driverId: result.salary.driver_id,
      summary: `Salary payment ₹${d.amount}`,
    });

    res.status(201).json(result);
  })
);

router.post(
  '/sync-allowances',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const month = String(req.body.salaryMonth || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) throw new HttpError(400, 'Valid YYYY-MM salaryMonth required');

    const drivers = await query<{ id: number; assigned_vehicle_id: number | null; default_monthly_salary: number }>(
      `SELECT id, assigned_vehicle_id, default_monthly_salary::float8 FROM drivers WHERE status = 'active'`
    );
    for (const drv of drivers.rows) {
      const allowRes = await query<{ total: number }>(
        `SELECT COALESCE(SUM(trip_allowance), 0)::float8 AS total
         FROM trips
         WHERE driver_id = $1 AND TO_CHAR(trip_date, 'YYYY-MM') = $2 AND status <> 'cancelled'`,
        [drv.id, month]
      );
      const allow = allowRes.rows[0]?.total || 0;
      const ex = await query(`SELECT * FROM salary_records WHERE driver_id = $1 AND salary_month = $2`, [
        drv.id,
        month,
      ]);
      const fixed = ex.rows[0] ? Number(ex.rows[0].fixed_salary) : drv.default_monthly_salary;
      const inc = ex.rows[0] ? Number(ex.rows[0].incentives) : 0;
      const ded = ex.rows[0] ? Number(ex.rows[0].deductions) : 0;
      const adv = ex.rows[0] ? Number(ex.rows[0].advance_payments) : 0;
      const paid = ex.rows[0] ? Number(ex.rows[0].amount_paid) : 0;
      const calc = computeSalaryTotals({
        fixedSalary: fixed,
        tripAllowances: allow,
        incentives: inc,
        deductions: ded,
        advancePayments: adv,
        amountPaid: paid,
      });
      await query(
        `INSERT INTO salary_records
           (driver_id, vehicle_id, salary_month, fixed_salary, trip_allowances, incentives, deductions, total_salary, advance_payments, amount_paid, outstanding_balance, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         ON CONFLICT (driver_id, salary_month) DO UPDATE SET
           trip_allowances = EXCLUDED.trip_allowances,
           total_salary = EXCLUDED.total_salary,
           outstanding_balance = EXCLUDED.outstanding_balance,
           status = EXCLUDED.status,
           updated_at = NOW()`,
        [drv.id, drv.assigned_vehicle_id, month, fixed, allow, inc, ded, calc.totalSalary, adv, paid, calc.outstandingBalance, calc.status]
      );
    }
    res.json({ message: `Trip allowances synced for ${month}` });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM salary_records WHERE id = $1 RETURNING id`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Salary record not found');
    await logAudit({
      req,
      action: 'DELETE_SALARY',
      entityType: 'salary_record',
      entityId: id,
      summary: `Deleted salary record #${id}`,
    });
    res.json({ message: 'Deleted' });
  })
);

export default router;
