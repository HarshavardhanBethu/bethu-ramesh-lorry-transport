import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { resolveDateRange } from '../utils/dateFilter.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const fuelSchema = z.object({
  fuelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  vehicleId: z.coerce.number().int().positive().optional(),
  driverId: z.coerce.number().int().positive().optional().nullable(),
  fuelStation: z.string().trim().min(1).max(180),
  litres: z.coerce.number().positive(),
  pricePerLitre: z.coerce.number().positive(),
  odometerReading: z.coerce.number().min(0).optional().nullable(),
  previousOdometer: z.coerce.number().min(0).optional().nullable(),
  tripId: z.coerce.number().int().positive().optional().nullable(),
  receiptId: z.coerce.number().int().positive().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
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
      conditions.push(`f.fuel_date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(String(req.query.endDate).slice(0, 10));
      conditions.push(`f.fuel_date <= $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT f.*, v.registration_number AS vehicle_reg, v.label AS vehicle_label,
              d.full_name AS driver_name, t.trip_code
       FROM fuel_records f
       JOIN vehicles v ON v.id = f.vehicle_id
       LEFT JOIN drivers d ON d.id = f.driver_id
       LEFT JOIN trips t ON t.id = f.trip_id
       ${where}
       ORDER BY f.fuel_date DESC, f.id DESC`,
      params
    );
    res.json({ records: r.rows });
  })
);

router.get(
  '/summary',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const range = resolveDateRange(req.query as Record<string, unknown>);
    const totals = await query(
      `SELECT
         COALESCE(SUM(litres), 0)::float8 AS total_litres,
         COALESCE(SUM(total_amount), 0)::float8 AS total_cost,
         COALESCE(SUM(km_travelled), 0)::float8 AS total_km,
         CASE WHEN SUM(litres) > 0 AND SUM(km_travelled) > 0
              THEN ROUND((SUM(km_travelled) / SUM(litres))::numeric, 2)::float8
              ELSE 0 END AS avg_mileage,
         CASE WHEN SUM(km_travelled) > 0
              THEN ROUND((SUM(total_amount) / SUM(km_travelled))::numeric, 2)::float8
              ELSE 0 END AS cost_per_km
       FROM fuel_records
       WHERE fuel_date BETWEEN $1 AND $2`,
      [range.startDate, range.endDate]
    );
    const byVehicle = await query(
      `SELECT v.id, v.registration_number, v.label,
              COALESCE(SUM(f.litres), 0)::float8 AS litres,
              COALESCE(SUM(f.total_amount), 0)::float8 AS total_cost,
              COALESCE(SUM(f.km_travelled), 0)::float8 AS total_km,
              CASE WHEN SUM(f.litres) > 0 AND SUM(f.km_travelled) > 0
                   THEN ROUND((SUM(f.km_travelled) / SUM(f.litres))::numeric, 2)::float8
                   ELSE 0 END AS avg_mileage,
              CASE WHEN SUM(f.km_travelled) > 0
                   THEN ROUND((SUM(f.total_amount) / SUM(f.km_travelled))::numeric, 2)::float8
                   ELSE 0 END AS cost_per_km
       FROM vehicles v
       LEFT JOIN fuel_records f ON f.vehicle_id = v.id AND f.fuel_date BETWEEN $1 AND $2
       GROUP BY v.id, v.registration_number, v.label
       ORDER BY v.id ASC`,
      [range.startDate, range.endDate]
    );
    res.json({ range, summary: totals.rows[0], byVehicle: byVehicle.rows });
  })
);

router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const d = fuelSchema.parse(req.body);
    const vehicleId = req.user!.role === 'driver' ? req.user!.vehicleId : d.vehicleId;
    const driverId = req.user!.role === 'driver' ? req.user!.driverId : d.driverId ?? null;
    if (!vehicleId) throw new HttpError(400, 'Vehicle is required');

    // Auto-lookup previous odometer if not supplied
    let prevOdo = d.previousOdometer ?? null;
    if (prevOdo == null && d.odometerReading != null) {
      const prevRes = await query<{ odometer_reading: number | null }>(
        `SELECT odometer_reading::float8 FROM fuel_records
         WHERE vehicle_id = $1 AND odometer_reading IS NOT NULL AND odometer_reading < $2
         ORDER BY odometer_reading DESC LIMIT 1`,
        [vehicleId, d.odometerReading]
      );
      prevOdo = prevRes.rows[0]?.odometer_reading ?? null;
    }

    const totalAmount = Number((d.litres * d.pricePerLitre).toFixed(2));
    const kmTravelled =
      d.odometerReading != null && prevOdo != null && d.odometerReading > prevOdo
        ? Number((d.odometerReading - prevOdo).toFixed(2))
        : null;
    const mileage = kmTravelled != null ? Number((kmTravelled / d.litres).toFixed(2)) : null;
    const costPerKm = kmTravelled != null ? Number((totalAmount / kmTravelled).toFixed(2)) : null;

    const r = await query(
      `INSERT INTO fuel_records (
        fuel_date, vehicle_id, driver_id, fuel_station, litres, price_per_litre,
        total_amount, odometer_reading, previous_odometer, km_travelled,
        mileage_kmpl, cost_per_km, trip_id, receipt_id, notes, entered_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
      RETURNING *`,
      [
        d.fuelDate,
        vehicleId,
        driverId,
        d.fuelStation,
        d.litres,
        d.pricePerLitre,
        totalAmount,
        d.odometerReading ?? null,
        prevOdo,
        kmTravelled,
        mileage,
        costPerKm,
        d.tripId || null,
        d.receiptId || null,
        d.notes || null,
        req.user!.id,
      ]
    );

    if (d.odometerReading != null) {
      await query(
        `UPDATE vehicles SET current_odometer = GREATEST(current_odometer, $1), updated_at = NOW() WHERE id = $2`,
        [d.odometerReading, vehicleId]
      );
    }

    await logAudit({
      req,
      action: 'CREATE_FUEL',
      entityType: 'fuel_record',
      entityId: r.rows[0].id,
      summary: `Logged diesel ${d.litres}L @ ₹${d.pricePerLitre} = ₹${totalAmount}`,
    });
    emitRealtimeEvent({
      type: 'fuel:changed',
      entityId: r.rows[0].id,
      driverId,
      vehicleId,
      summary: `Diesel ${d.litres}L logged`,
    });
    res.status(201).json({ record: r.rows[0] });
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM fuel_records WHERE id = $1 RETURNING id`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Fuel record not found');
    await logAudit({
      req,
      action: 'DELETE_FUEL',
      entityType: 'fuel_record',
      entityId: id,
      summary: `Deleted fuel record #${id}`,
    });
    res.json({ message: 'Deleted' });
  })
);

export default router;
