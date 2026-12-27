import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notify.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const TRIP_STATUSES = [
  'planned',
  'loading',
  'loaded',
  'in_transit',
  'delivered',
  'payment_pending',
  'completed',
  'cancelled',
] as const;

const createTripSchema = z.object({
  tripDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleId: z.coerce.number().int().positive().optional(),
  driverId: z.coerce.number().int().positive().optional(),
  tripType: z.enum(['own_load', 'company_trip']),
  customerId: z.coerce.number().int().positive().optional().nullable(),
  customerName: z.string().trim().min(1).max(140),
  companyName: z.string().trim().max(160).optional().nullable(),
  customerContact: z.string().trim().max(30).optional().nullable(),
  loadingLocation: z.string().trim().min(1).max(200),
  unloadingLocation: z.string().trim().min(1).max(200),
  material: z.string().trim().min(1).max(160),
  quantity: z.coerce.number().min(0).default(0),
  quantityUnit: z.string().trim().max(30).default('Tons'),
  freightAmount: z.coerce.number().min(0).default(0),
  advanceAmount: z.coerce.number().min(0).default(0),
  tripAllowance: z.coerce.number().min(0).default(0),
  startOdometer: z.coerce.number().min(0).optional().nullable(),
  endOdometer: z.coerce.number().min(0).optional().nullable(),
  status: z.enum(TRIP_STATUSES).default('planned'),
  notes: z.string().trim().max(1000).optional().nullable(),
});

async function generateTripCode(tripDate: string): Promise<string> {
  const year = tripDate.slice(0, 4);
  const r = await query<{ max_num: string | null }>(
    `SELECT MAX(SUBSTRING(trip_code FROM '[0-9]+$')::int)::text AS max_num
     FROM trips
     WHERE trip_code LIKE $1`,
    [`BRLT-${year}-%`]
  );
  const next = (Number(r.rows[0]?.max_num || 0) || 0) + 1;
  return `BRLT-${year}-${String(next).padStart(4, '0')}`;
}

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    // Strict server-side driver scoping
    if (req.user!.role === 'driver') {
      if (!req.user!.driverId) throw new HttpError(403, 'Driver profile not assigned');
      params.push(req.user!.driverId);
      conditions.push(`t.driver_id = $${params.length}`);
    } else {
      if (req.query.vehicleId) {
        params.push(Number(req.query.vehicleId));
        conditions.push(`t.vehicle_id = $${params.length}`);
      }
      if (req.query.driverId) {
        params.push(Number(req.query.driverId));
        conditions.push(`t.driver_id = $${params.length}`);
      }
    }

    if (req.query.status && req.query.status !== 'all') {
      params.push(String(req.query.status));
      conditions.push(`t.status = $${params.length}`);
    }
    if (req.query.tripType && req.query.tripType !== 'all') {
      params.push(String(req.query.tripType));
      conditions.push(`t.trip_type = $${params.length}`);
    }
    if (req.query.startDate) {
      params.push(String(req.query.startDate).slice(0, 10));
      conditions.push(`t.trip_date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(String(req.query.endDate).slice(0, 10));
      conditions.push(`t.trip_date <= $${params.length}`);
    }
    if (req.query.search) {
      const q = `%${String(req.query.search).trim()}%`;
      params.push(q);
      const p = `$${params.length}`;
      conditions.push(
        `(t.trip_code ILIKE ${p} OR t.customer_name ILIKE ${p} OR COALESCE(t.company_name,'') ILIKE ${p}
          OR t.loading_location ILIKE ${p} OR t.unloading_location ILIKE ${p} OR t.material ILIKE ${p}
          OR v.registration_number ILIKE ${p})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT t.*,
              v.registration_number AS vehicle_reg,
              v.label AS vehicle_label,
              d.full_name AS driver_name,
              d.driver_code,
              (SELECT COUNT(*)::int FROM trip_receipts r WHERE r.trip_id = t.id) AS receipt_count
       FROM trips t
       JOIN vehicles v ON v.id = t.vehicle_id
       JOIN drivers d ON d.id = t.driver_id
       ${whereClause}
       ORDER BY t.trip_date DESC, t.id DESC`,
      params
    );

    // Strip confidential company-level revenue fields? Drivers can see their trip's load info
    // (they enter freight/advance when creating/managing their own trip, but never other trips or company totals).
    res.json({ trips: r.rows });
  })
);

router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(
      `SELECT t.*,
              v.registration_number AS vehicle_reg,
              v.label AS vehicle_label,
              d.full_name AS driver_name
       FROM trips t
       JOIN vehicles v ON v.id = t.vehicle_id
       JOIN drivers d ON d.id = t.driver_id
       WHERE t.id = $1`,
      [id]
    );
    const trip = r.rows[0];
    if (!trip) throw new HttpError(404, 'Trip not found');

    if (req.user!.role === 'driver' && trip.driver_id !== req.user!.driverId) {
      throw new HttpError(403, 'Forbidden: You can only view your own trips');
    }

    const receipts = await query(
      `SELECT r.id, r.trip_id, r.category, r.original_filename, r.mime_type, r.file_size_bytes,
              r.notes, r.uploaded_at, u.full_name AS uploader_name, r.is_demo
       FROM trip_receipts r
       JOIN users u ON u.id = r.uploaded_by
       WHERE r.trip_id = $1
       ORDER BY r.uploaded_at DESC`,
      [id]
    );

    res.json({ trip, receipts: receipts.rows });
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = createTripSchema.parse(req.body);

    let vehicleId: number;
    let driverId: number;

    if (req.user!.role === 'driver') {
      // Force driver's own assigned vehicle & driver identity server-side
      if (!req.user!.driverId || !req.user!.vehicleId) {
        throw new HttpError(403, 'Driver does not have an assigned lorry');
      }
      driverId = req.user!.driverId;
      vehicleId = req.user!.vehicleId;
    } else {
      if (!data.vehicleId || !data.driverId) {
        throw new HttpError(400, 'Vehicle and driver are required');
      }
      vehicleId = data.vehicleId;
      driverId = data.driverId;
    }

    const tripCode = await generateTripCode(data.tripDate);
    const remainingPayment = Math.max(0, Number((data.freightAmount - data.advanceAmount).toFixed(2)));
    const distanceKm =
      data.startOdometer != null && data.endOdometer != null && data.endOdometer >= data.startOdometer
        ? Number((data.endOdometer - data.startOdometer).toFixed(2))
        : null;

    // Auto-match existing customer if not explicitly provided
    let customerId = data.customerId ?? null;
    if (!customerId && data.customerName) {
      const custRes = await query<{ id: number }>(
        `SELECT id FROM customers WHERE LOWER(customer_name) = LOWER($1) LIMIT 1`,
        [data.customerName]
      );
      if (custRes.rows[0]) customerId = custRes.rows[0].id;
    }

    const r = await query(
      `INSERT INTO trips (
        trip_code, trip_date, vehicle_id, driver_id, trip_type,
        customer_id, customer_name, company_name, customer_contact,
        loading_location, unloading_location, material, quantity, quantity_unit,
        freight_amount, advance_amount, remaining_payment, trip_allowance,
        start_odometer, end_odometer, distance_km, status, notes, created_by, updated_by
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$24
      ) RETURNING *`,
      [
        tripCode,
        data.tripDate,
        vehicleId,
        driverId,
        data.tripType,
        customerId,
        data.customerName,
        data.companyName || null,
        data.customerContact || null,
        data.loadingLocation,
        data.unloadingLocation,
        data.material,
        data.quantity,
        data.quantityUnit,
        data.freightAmount,
        data.advanceAmount,
        remainingPayment,
        data.tripAllowance,
        data.startOdometer ?? null,
        data.endOdometer ?? null,
        distanceKm,
        data.status,
        data.notes || null,
        req.user!.id,
      ]
    );

    const created = r.rows[0];
    if (data.endOdometer != null) {
      await query(
        `UPDATE vehicles SET current_odometer = GREATEST(current_odometer, $1), updated_at = NOW() WHERE id = $2`,
        [data.endOdometer, vehicleId]
      );
    }

    await createNotification({
      type: 'new_trip',
      titleEn: `New Trip Created: ${tripCode}`,
      titleTe: `కొత్త ట్రిప్ నమోదైంది: ${tripCode}`,
      messageEn: `${data.loadingLocation} → ${data.unloadingLocation} (${data.material}) added by ${req.user!.fullName}.`,
      messageTe: `${data.loadingLocation} → ${data.unloadingLocation} (${data.material}) ${req.user!.fullName} ద్వారా చేర్చబడింది.`,
      severity: 'info',
      entityType: 'trip',
      entityId: created.id,
      dedupeKey: `trip-new-${created.id}`,
    });

    await logAudit({
      req,
      action: 'CREATE_TRIP',
      entityType: 'trip',
      entityId: created.id,
      summary: `Created trip ${tripCode} (${data.loadingLocation} → ${data.unloadingLocation})`,
    });

    emitRealtimeEvent({
      type: 'trip:changed',
      entityId: created.id,
      driverId,
      vehicleId,
      summary: `Trip ${tripCode} created`,
    });

    res.status(201).json({ trip: created });
  })
);

router.patch(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const existingRes = await query(`SELECT * FROM trips WHERE id = $1`, [id]);
    const existing = existingRes.rows[0];
    if (!existing) throw new HttpError(404, 'Trip not found');

    if (req.user!.role === 'driver' && existing.driver_id !== req.user!.driverId) {
      throw new HttpError(403, 'Forbidden: You can only update your own trips');
    }

    const updateSchema = createTripSchema.partial();
    const d = updateSchema.parse(req.body);

    const nextFreight = d.freightAmount ?? Number(existing.freight_amount);
    const nextAdvance = d.advanceAmount ?? Number(existing.advance_amount);
    const nextRemaining =
      req.user!.role === 'owner'
        ? Math.max(0, Number((nextFreight - nextAdvance).toFixed(2)))
        : Math.max(0, Number((nextFreight - nextAdvance).toFixed(2)));

    const startOdo = d.startOdometer !== undefined ? d.startOdometer : existing.start_odometer;
    const endOdo = d.endOdometer !== undefined ? d.endOdometer : existing.end_odometer;
    const distanceKm =
      startOdo != null && endOdo != null && Number(endOdo) >= Number(startOdo)
        ? Number((Number(endOdo) - Number(startOdo)).toFixed(2))
        : null;

    // Drivers cannot reassign trips to another vehicle/driver
    const vehicleId = req.user!.role === 'owner' ? d.vehicleId ?? existing.vehicle_id : existing.vehicle_id;
    const driverId = req.user!.role === 'owner' ? d.driverId ?? existing.driver_id : existing.driver_id;

    // Drivers cannot set cancelled or reduce financial amounts arbitrarily after completed
    if (req.user!.role === 'driver' && existing.status === 'completed') {
      throw new HttpError(403, 'Completed trips cannot be modified by drivers');
    }

    const r = await query(
      `UPDATE trips SET
         trip_date = $1,
         vehicle_id = $2,
         driver_id = $3,
         trip_type = $4,
         customer_id = $5,
         customer_name = $6,
         company_name = $7,
         customer_contact = $8,
         loading_location = $9,
         unloading_location = $10,
         material = $11,
         quantity = $12,
         quantity_unit = $13,
         freight_amount = $14,
         advance_amount = $15,
         remaining_payment = $16,
         trip_allowance = $17,
         start_odometer = $18,
         end_odometer = $19,
         distance_km = $20,
         status = $21,
         notes = $22,
         updated_by = $23,
         updated_at = NOW()
       WHERE id = $24
       RETURNING *`,
      [
        d.tripDate ?? existing.trip_date,
        vehicleId,
        driverId,
        d.tripType ?? existing.trip_type,
        d.customerId !== undefined ? d.customerId : existing.customer_id,
        d.customerName ?? existing.customer_name,
        d.companyName !== undefined ? d.companyName : existing.company_name,
        d.customerContact !== undefined ? d.customerContact : existing.customer_contact,
        d.loadingLocation ?? existing.loading_location,
        d.unloadingLocation ?? existing.unloading_location,
        d.material ?? existing.material,
        d.quantity ?? existing.quantity,
        d.quantityUnit ?? existing.quantity_unit,
        nextFreight,
        nextAdvance,
        nextRemaining,
        d.tripAllowance ?? existing.trip_allowance,
        startOdo,
        endOdo,
        distanceKm,
        d.status ?? existing.status,
        d.notes !== undefined ? d.notes : existing.notes,
        req.user!.id,
        id,
      ]
    );

    const updated = r.rows[0];
    if (endOdo != null) {
      await query(
        `UPDATE vehicles SET current_odometer = GREATEST(current_odometer, $1), updated_at = NOW() WHERE id = $2`,
        [Number(endOdo), vehicleId]
      );
    }

    if (d.status === 'completed' && existing.status !== 'completed') {
      await createNotification({
        type: 'trip_completed',
        titleEn: `Trip Completed: ${updated.trip_code}`,
        titleTe: `ట్రిప్ పూర్తయింది: ${updated.trip_code}`,
        messageEn: `${updated.loading_location} → ${updated.unloading_location} marked completed by ${req.user!.fullName}.`,
        messageTe: `${updated.loading_location} → ${updated.unloading_location} ${req.user!.fullName} ద్వారా పూర్తయినట్లు గుర్తించబడింది.`,
        severity: 'success',
        entityType: 'trip',
        entityId: updated.id,
        dedupeKey: `trip-done-${updated.id}`,
      });
    }

    await logAudit({
      req,
      action: 'UPDATE_TRIP',
      entityType: 'trip',
      entityId: id,
      summary: `Updated trip ${updated.trip_code} (status: ${updated.status})`,
    });

    emitRealtimeEvent({
      type: 'trip:changed',
      entityId: id,
      driverId: updated.driver_id,
      vehicleId: updated.vehicle_id,
      summary: `Trip ${updated.trip_code} updated`,
    });

    res.json({ trip: updated });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM trips WHERE id = $1 RETURNING trip_code`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Trip not found');
    await logAudit({
      req,
      action: 'DELETE_TRIP',
      entityType: 'trip',
      entityId: id,
      summary: `Deleted trip ${r.rows[0].trip_code}`,
    });
    res.json({ message: 'Trip deleted' });
  })
);

export default router;
