import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query, withTransaction } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user!.role === 'owner') {
      const r = await query(
        `SELECT v.*,
                d.full_name AS driver_name,
                d.driver_code,
                d.phone AS driver_phone,
                (SELECT COUNT(*)::int FROM trips t WHERE t.vehicle_id = v.id) AS total_trips,
                (SELECT COUNT(*)::int FROM trips t WHERE t.vehicle_id = v.id AND t.status = 'completed') AS completed_trips
         FROM vehicles v
         LEFT JOIN drivers d ON d.id = v.assigned_driver_id
         ORDER BY v.id ASC`
      );
      res.json({ vehicles: r.rows });
      return;
    }

    // Drivers only see their own assigned lorry
    const r = await query(
      `SELECT v.id, v.registration_number, v.label, v.make_model, v.capacity_tons,
              v.manufacture_year, v.current_odometer, v.status,
              d.full_name AS driver_name, d.driver_code, d.phone AS driver_phone
       FROM vehicles v
       LEFT JOIN drivers d ON d.id = v.assigned_driver_id
       WHERE v.id = $1`,
      [req.user!.vehicleId]
    );
    res.json({ vehicles: r.rows });
  })
);

router.post(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      registrationNumber: z.string().trim().min(4).max(30),
      label: z.string().trim().min(1).max(60),
      makeModel: z.string().trim().max(120).optional().nullable(),
      capacityTons: z.coerce.number().min(0).max(200).optional().nullable(),
      manufactureYear: z.coerce.number().int().min(1980).max(2050).optional().nullable(),
      currentOdometer: z.coerce.number().min(0).default(0),
      monthlyEmiPrincipal: z.coerce.number().min(0).default(0),
      monthlyDepreciation: z.coerce.number().min(0).default(0),
      status: z.enum(['active', 'maintenance', 'inactive']).default('active'),
    });
    const d = schema.parse(req.body);
    const r = await query(
      `INSERT INTO vehicles (registration_number, label, make_model, capacity_tons, manufacture_year, current_odometer, monthly_emi_principal, monthly_depreciation, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        d.registrationNumber.toUpperCase(),
        d.label,
        d.makeModel || null,
        d.capacityTons ?? null,
        d.manufactureYear ?? null,
        d.currentOdometer,
        d.monthlyEmiPrincipal,
        d.monthlyDepreciation,
        d.status,
      ]
    );
    await logAudit({
      req,
      action: 'CREATE_VEHICLE',
      entityType: 'vehicle',
      entityId: r.rows[0].id,
      summary: `Added vehicle ${r.rows[0].registration_number}`,
    });
    res.status(201).json({ vehicle: r.rows[0] });
  })
);

router.patch(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      label: z.string().trim().min(1).max(60).optional(),
      makeModel: z.string().trim().max(120).optional().nullable(),
      capacityTons: z.coerce.number().min(0).optional().nullable(),
      currentOdometer: z.coerce.number().min(0).optional(),
      monthlyEmiPrincipal: z.coerce.number().min(0).optional(),
      monthlyDepreciation: z.coerce.number().min(0).optional(),
      assignedDriverId: z.coerce.number().int().optional().nullable(),
      status: z.enum(['active', 'maintenance', 'inactive']).optional(),
    });
    const d = schema.parse(req.body);
    const sets: string[] = ['updated_at = NOW()'];
    const params: unknown[] = [];
    const map: Record<string, unknown> = {
      label: d.label,
      make_model: d.makeModel,
      capacity_tons: d.capacityTons,
      current_odometer: d.currentOdometer,
      monthly_emi_principal: d.monthlyEmiPrincipal,
      monthly_depreciation: d.monthlyDepreciation,
      assigned_driver_id: d.assignedDriverId,
      status: d.status,
    };
    for (const [col, val] of Object.entries(map)) {
      if (val !== undefined) {
        params.push(val);
        sets.push(`${col} = $${params.length}`);
      }
    }
    params.push(id);
    const r = await query(
      `UPDATE vehicles SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (r.rowCount === 0) throw new HttpError(404, 'Vehicle not found');
    await logAudit({
      req,
      action: 'UPDATE_VEHICLE',
      entityType: 'vehicle',
      entityId: id,
      summary: `Updated vehicle ${r.rows[0].registration_number}`,
    });
    res.json({ vehicle: r.rows[0] });
  })
);

router.get(
  '/drivers',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (req.user!.role === 'owner') {
      const r = await query(
        `SELECT d.*, u.username, u.is_active AS account_active,
                v.registration_number AS vehicle_reg, v.label AS vehicle_label,
                (SELECT COUNT(*)::int FROM trips t WHERE t.driver_id = d.id) AS total_trips
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
         ORDER BY d.id ASC`
      );
      res.json({ drivers: r.rows });
      return;
    }

    // Drivers only see their own driver profile
    const r = await query(
      `SELECT d.id, d.driver_code, d.full_name, d.phone, d.license_number, d.license_expiry,
              d.assigned_vehicle_id, d.status,
              v.registration_number AS vehicle_reg, v.label AS vehicle_label
       FROM drivers d
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       WHERE d.id = $1`,
      [req.user!.driverId]
    );
    res.json({ drivers: r.rows });
  })
);

// Owner can add new driver accounts cleanly for scalability
router.post(
  '/drivers',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      username: z.string().trim().min(3).max(50),
      password: z.string().min(8).max(128),
      fullName: z.string().trim().min(2).max(120),
      phone: z.string().trim().max(30).optional().nullable(),
      licenseNumber: z.string().trim().max(60).optional().nullable(),
      licenseExpiry: z.string().optional().nullable(),
      assignedVehicleId: z.coerce.number().int().optional().nullable(),
      defaultMonthlySalary: z.coerce.number().min(0).default(0),
      address: z.string().trim().max(300).optional().nullable(),
      emergencyContact: z.string().trim().max(30).optional().nullable(),
    });
    const d = schema.parse(req.body);
    const passwordHash = await bcrypt.hash(d.password, 12);

    const created = await withTransaction(async (tx) => {
      const u = await tx.query<{ id: number }>(
        `INSERT INTO users (username, password_hash, full_name, role, phone)
         VALUES ($1,$2,$3,'driver',$4)
         RETURNING id`,
        [d.username.toLowerCase(), passwordHash, d.fullName, d.phone || null]
      );
      const countRes = await tx.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM drivers`);
      const nextCode = `DRV-${String(Number(countRes.rows[0].cnt) + 1).padStart(3, '0')}`;
      const dr = await tx.query(
        `INSERT INTO drivers (user_id, driver_code, full_name, phone, license_number, license_expiry, assigned_vehicle_id, default_monthly_salary, joining_date, address, emergency_contact)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,CURRENT_DATE,$9,$10)
         RETURNING *`,
        [
          u.rows[0].id,
          nextCode,
          d.fullName,
          d.phone || null,
          d.licenseNumber || null,
          d.licenseExpiry || null,
          d.assignedVehicleId || null,
          d.defaultMonthlySalary,
          d.address || null,
          d.emergencyContact || null,
        ]
      );
      if (d.assignedVehicleId) {
        await tx.query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [
          dr.rows[0].id,
          d.assignedVehicleId,
        ]);
      }
      return dr.rows[0];
    });

    await logAudit({
      req,
      action: 'CREATE_DRIVER',
      entityType: 'driver',
      entityId: created.id,
      summary: `Created driver ${created.full_name} (${created.driver_code})`,
    });
    res.status(201).json({ driver: created });
  })
);

router.patch(
  '/drivers/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      username: z
        .string()
        .trim()
        .min(3)
        .max(50)
        .regex(/^[a-zA-Z0-9._-]+$/)
        .optional(),
      phone: z.string().trim().max(30).optional().nullable(),
      licenseNumber: z.string().trim().max(60).optional().nullable(),
      licenseExpiry: z.string().optional().nullable(),
      assignedVehicleId: z.coerce.number().int().optional().nullable(),
      defaultMonthlySalary: z.coerce.number().min(0).optional(),
      status: z.enum(['active', 'on_leave', 'inactive']).optional(),
      address: z.string().trim().max(300).optional().nullable(),
      resetPassword: z.string().min(8).max(128).optional().or(z.literal('')),
    });
    const d = schema.parse(req.body);
    const existingDr = await query<{ id: number; user_id: number; full_name: string }>(
      `SELECT id, user_id, full_name FROM drivers WHERE id = $1`,
      [id]
    );
    if (existingDr.rowCount === 0) throw new HttpError(404, 'Driver not found');
    const userId = existingDr.rows[0].user_id;

    // Update linked user login name / phone / full_name / optional password reset
    const uSets: string[] = ['updated_at = NOW()'];
    const uParams: unknown[] = [];
    if (d.fullName !== undefined) { uParams.push(d.fullName); uSets.push(`full_name = $${uParams.length}`); }
    if (d.username !== undefined) { uParams.push(d.username.toLowerCase()); uSets.push(`username = $${uParams.length}`); }
    if (d.phone !== undefined) { uParams.push(d.phone || null); uSets.push(`phone = $${uParams.length}`); }
    if (d.resetPassword) {
      const hash = await bcrypt.hash(d.resetPassword, 12);
      uParams.push(hash);
      uSets.push(`password_hash = $${uParams.length}`);
      uSets.push(`token_version = token_version + 1`);
    }
    if (uParams.length > 0) {
      uParams.push(userId);
      await query(`UPDATE users SET ${uSets.join(', ')} WHERE id = $${uParams.length}`, uParams);
    }

    const sets: string[] = ['updated_at = NOW()'];
    const params: unknown[] = [];
    const map: Record<string, unknown> = {
      full_name: d.fullName,
      phone: d.phone,
      license_number: d.licenseNumber,
      license_expiry: d.licenseExpiry || null,
      assigned_vehicle_id: d.assignedVehicleId,
      default_monthly_salary: d.defaultMonthlySalary,
      status: d.status,
      address: d.address,
    };
    for (const [col, val] of Object.entries(map)) {
      if (val !== undefined) {
        params.push(val);
        sets.push(`${col} = $${params.length}`);
      }
    }
    params.push(id);
    const r = await query(
      `UPDATE drivers SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    await logAudit({
      req,
      action: 'UPDATE_DRIVER',
      entityType: 'driver',
      entityId: id,
      summary: `Updated driver ${r.rows[0].full_name}`,
    });
    res.json({ driver: r.rows[0] });
  })
);

export default router;
