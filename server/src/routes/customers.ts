import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const customerSchema = z.object({
  customerName: z.string().trim().min(1).max(140),
  companyName: z.string().trim().max(160).optional().nullable(),
  contactNumber: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().optional().or(z.literal('')).nullable(),
  address: z.string().trim().max(400).optional().nullable(),
  gstNumber: z.string().trim().max(30).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const paymentSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  tripId: z.coerce.number().int().positive().optional().nullable(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  paymentType: z.enum(['advance', 'partial', 'full']),
  amount: z.coerce.number().positive(),
  paymentMethod: z.string().trim().max(30).default('bank_transfer'),
  referenceNumber: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

// Driver can read minimal customer names for trip form dropdown
router.get(
  '/lookup',
  requireAuth,
  asyncHandler(async (_req, res) => {
    const r = await query(
      `SELECT id, customer_name, company_name, contact_number FROM customers ORDER BY customer_name ASC`
    );
    res.json({ customers: r.rows });
  })
);

router.get(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const search = String(req.query.search || '').trim();
    const params: unknown[] = [];
    let where = '';
    if (search) {
      params.push(`%${search}%`);
      where = `WHERE c.customer_name ILIKE $1 OR COALESCE(c.company_name,'') ILIKE $1 OR COALESCE(c.contact_number,'') ILIKE $1`;
    }
    const r = await query(
      `SELECT c.*,
              COALESCE((SELECT COUNT(*)::int FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'), 0) AS total_trips,
              COALESCE((SELECT SUM(t.freight_amount)::float8 FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'), 0) AS total_business,
              COALESCE((SELECT SUM(p.amount)::float8 FROM customer_payments p WHERE p.customer_id = c.id), 0) AS total_payments_recorded,
              COALESCE((SELECT SUM(t.remaining_payment)::float8 FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'), 0) AS outstanding_payments
       FROM customers c
       ${where}
       ORDER BY c.id DESC`,
      params
    );
    res.json({ customers: r.rows });
  })
);

router.get(
  '/:id/ledger',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const cRes = await query(`SELECT * FROM customers WHERE id = $1`, [id]);
    if (cRes.rowCount === 0) throw new HttpError(404, 'Customer not found');

    const trips = await query(
      `SELECT t.*, v.registration_number AS vehicle_reg, d.full_name AS driver_name
       FROM trips t
       JOIN vehicles v ON v.id = t.vehicle_id
       JOIN drivers d ON d.id = t.driver_id
       WHERE t.customer_id = $1
       ORDER BY t.trip_date DESC, t.id DESC`,
      [id]
    );
    const payments = await query(
      `SELECT p.*, t.trip_code, u.full_name AS recorded_by_name
       FROM customer_payments p
       LEFT JOIN trips t ON t.id = p.trip_id
       LEFT JOIN users u ON u.id = p.recorded_by
       WHERE p.customer_id = $1
       ORDER BY p.payment_date DESC, p.id DESC`,
      [id]
    );
    res.json({ customer: cRes.rows[0], trips: trips.rows, payments: payments.rows });
  })
);

router.post(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const d = customerSchema.parse(req.body);
    const r = await query(
      `INSERT INTO customers (customer_name, company_name, contact_number, email, address, gst_number, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        d.customerName,
        d.companyName || null,
        d.contactNumber || null,
        d.email || null,
        d.address || null,
        d.gstNumber || null,
        d.notes || null,
      ]
    );
    await logAudit({
      req,
      action: 'CREATE_CUSTOMER',
      entityType: 'customer',
      entityId: r.rows[0].id,
      summary: `Created customer ${d.customerName}`,
    });
    res.status(201).json({ customer: r.rows[0] });
  })
);

router.patch(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const d = customerSchema.partial().parse(req.body);
    const exRes = await query(`SELECT * FROM customers WHERE id = $1`, [id]);
    const ex = exRes.rows[0];
    if (!ex) throw new HttpError(404, 'Customer not found');
    const r = await query(
      `UPDATE customers SET
         customer_name = $1, company_name = $2, contact_number = $3,
         email = $4, address = $5, gst_number = $6, notes = $7, updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [
        d.customerName ?? ex.customer_name,
        d.companyName !== undefined ? d.companyName : ex.company_name,
        d.contactNumber !== undefined ? d.contactNumber : ex.contact_number,
        d.email !== undefined ? d.email || null : ex.email,
        d.address !== undefined ? d.address : ex.address,
        d.gstNumber !== undefined ? d.gstNumber : ex.gst_number,
        d.notes !== undefined ? d.notes : ex.notes,
        id,
      ]
    );
    res.json({ customer: r.rows[0] });
  })
);

router.post(
  '/payments',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const d = paymentSchema.parse(req.body);
    const payment = await withTransaction(async (tx) => {
      const p = await tx.query(
        `INSERT INTO customer_payments (customer_id, trip_id, payment_date, payment_type, amount, payment_method, reference_number, notes, recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          d.customerId,
          d.tripId || null,
          d.paymentDate,
          d.paymentType,
          d.amount,
          d.paymentMethod,
          d.referenceNumber || null,
          d.notes || null,
          req.user!.id,
        ]
      );
      if (d.tripId) {
        const tRes = await tx.query<{ advance_amount: number; freight_amount: number; status: string }>(
          `SELECT advance_amount::float8, freight_amount::float8, status FROM trips WHERE id = $1 FOR UPDATE`,
          [d.tripId]
        );
        if (tRes.rows[0]) {
          const newAdv = Number(tRes.rows[0].advance_amount) + d.amount;
          const newRem = Math.max(0, Number(tRes.rows[0].freight_amount) - newAdv);
          const nextStatus =
            newRem <= 0 && tRes.rows[0].status === 'payment_pending'
              ? 'completed'
              : tRes.rows[0].status;
          await tx.query(
            `UPDATE trips SET advance_amount = $1, remaining_payment = $2, status = $3, updated_at = NOW() WHERE id = $4`,
            [newAdv, newRem, nextStatus, d.tripId]
          );
        }
      }
      return p.rows[0];
    });

    await logAudit({
      req,
      action: 'RECORD_CUSTOMER_PAYMENT',
      entityType: 'customer_payment',
      entityId: payment.id,
      summary: `Recorded ${d.paymentType} payment of ₹${d.amount} for customer #${d.customerId}`,
    });
    emitRealtimeEvent({ type: 'customer:changed', entityId: d.customerId });
    res.status(201).json({ payment });
  })
);

export default router;
