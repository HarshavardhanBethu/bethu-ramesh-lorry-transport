import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { config } from '../config.js';
import {
  ALLOWED_MIME_TYPES,
  deletePrivateFile,
  getPrivateFileBuffer,
  putPrivateFile,
  sanitizeOriginalFilename,
} from '../storage/index.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notify.js';
import { emitRealtimeEvent } from '../utils/realtime.js';

const router = Router();

const RECEIPT_CATEGORIES = [
  'diesel_bill',
  'fastag_receipt',
  'toll_receipt',
  'loading_receipt',
  'unloading_receipt',
  'customer_payment_receipt',
  'repair_bill',
  'other_expenses',
] as const;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: config.maxUploadBytes,
    files: 15,
  },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES[file.mimetype]) {
      cb(new Error(`Unsupported file type: ${file.mimetype}. Allowed: JPG, JPEG, PNG, PDF, WebP.`));
      return;
    }
    cb(null, true);
  },
});

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'driver') {
      params.push(req.user!.driverId);
      conditions.push(`r.driver_id = $${params.length}`);
    } else {
      if (req.query.vehicleId) {
        params.push(Number(req.query.vehicleId));
        conditions.push(`r.vehicle_id = $${params.length}`);
      }
      if (req.query.driverId) {
        params.push(Number(req.query.driverId));
        conditions.push(`r.driver_id = $${params.length}`);
      }
    }

    if (req.query.tripId) {
      params.push(Number(req.query.tripId));
      conditions.push(`r.trip_id = $${params.length}`);
    }
    if (req.query.category && req.query.category !== 'all') {
      params.push(String(req.query.category));
      conditions.push(`r.category = $${params.length}`);
    }
    if (req.query.startDate) {
      params.push(String(req.query.startDate).slice(0, 10));
      conditions.push(`r.uploaded_at::date >= $${params.length}`);
    }
    if (req.query.endDate) {
      params.push(String(req.query.endDate).slice(0, 10));
      conditions.push(`r.uploaded_at::date <= $${params.length}`);
    }
    if (req.query.search) {
      params.push(`%${String(req.query.search).trim()}%`);
      const p = `$${params.length}`;
      conditions.push(
        `(r.original_filename ILIKE ${p} OR t.trip_code ILIKE ${p} OR t.customer_name ILIKE ${p} OR COALESCE(r.notes,'') ILIKE ${p} OR v.registration_number ILIKE ${p})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT r.id, r.trip_id, r.vehicle_id, r.driver_id, r.category,
              r.original_filename, r.storage_driver, r.mime_type, r.file_size_bytes,
              r.notes, r.uploaded_by, r.is_demo, r.uploaded_at,
              t.trip_code, t.trip_date, t.loading_location, t.unloading_location, t.customer_name,
              v.registration_number AS vehicle_reg, v.label AS vehicle_label,
              d.full_name AS driver_name,
              u.full_name AS uploader_name, u.role AS uploader_role
       FROM trip_receipts r
       JOIN trips t ON t.id = r.trip_id
       JOIN vehicles v ON v.id = r.vehicle_id
       JOIN drivers d ON d.id = r.driver_id
       JOIN users u ON u.id = r.uploaded_by
       ${whereClause}
       ORDER BY r.uploaded_at DESC, r.id DESC`,
      params
    );
    res.json({ receipts: r.rows });
  })
);

router.post(
  '/upload',
  requireAuth,
  upload.array('files', 15),
  asyncHandler(async (req, res) => {
    const bodySchema = z.object({
      tripId: z.coerce.number().int().positive(),
      category: z.enum(RECEIPT_CATEGORIES).default('other_expenses'),
      notes: z.string().trim().max(500).optional(),
    });
    const { tripId, category, notes } = bodySchema.parse(req.body);
    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      throw new HttpError(400, 'Please select at least one receipt file to upload');
    }

    const tripRes = await query<{
      id: number;
      trip_code: string;
      vehicle_id: number;
      driver_id: number;
    }>(`SELECT id, trip_code, vehicle_id, driver_id FROM trips WHERE id = $1`, [tripId]);
    const trip = tripRes.rows[0];
    if (!trip) throw new HttpError(404, 'Trip not found');

    if (req.user!.role === 'driver' && trip.driver_id !== req.user!.driverId) {
      throw new HttpError(403, 'Forbidden: You can only upload receipts for your own trips');
    }

    const uploadedRows = [];
    for (const file of files) {
      const safeName = sanitizeOriginalFilename(file.originalname);
      let stored;
      try {
        stored = await putPrivateFile(file.buffer, file.mimetype, safeName, 'rcp');
      } catch (err: any) {
        throw new HttpError(400, err.message || 'Invalid uploaded file');
      }

      const r = await query(
        `INSERT INTO trip_receipts (
           trip_id, vehicle_id, driver_id, category, original_filename,
           storage_key, storage_driver, mime_type, file_size_bytes, sha256_hash,
           notes, uploaded_by, is_demo
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,FALSE)
         RETURNING id, trip_id, vehicle_id, driver_id, category, original_filename, mime_type, file_size_bytes, notes, uploaded_at`,
        [
          trip.id,
          trip.vehicle_id,
          trip.driver_id,
          category,
          safeName,
          stored.storageKey,
          stored.storageDriver,
          file.mimetype,
          stored.sizeBytes,
          stored.sha256,
          notes || null,
          req.user!.id,
        ]
      );
      uploadedRows.push(r.rows[0]);
    }

    await createNotification({
      type: 'receipt_uploaded',
      titleEn: `${uploadedRows.length} Receipt(s) Uploaded — ${trip.trip_code}`,
      titleTe: `${uploadedRows.length} రసీదు(లు) అప్‌లోడ్ చేయబడ్డాయి — ${trip.trip_code}`,
      messageEn: `${req.user!.fullName} uploaded ${uploadedRows.length} ${category.replace(/_/g, ' ')} file(s) for trip ${trip.trip_code}.`,
      messageTe: `${req.user!.fullName} ట్రిప్ ${trip.trip_code} కోసం ${uploadedRows.length} రసీదు ఫైల్‌లను అప్‌లోడ్ చేశారు.`,
      severity: 'info',
      entityType: 'trip',
      entityId: trip.id,
    });

    await logAudit({
      req,
      action: 'UPLOAD_RECEIPTS',
      entityType: 'trip_receipt',
      entityId: uploadedRows[0]?.id,
      summary: `Uploaded ${uploadedRows.length} receipt(s) for trip ${trip.trip_code} (${category})`,
      metadata: { tripId: trip.id, count: uploadedRows.length, category },
    });

    emitRealtimeEvent({
      type: 'receipt:changed',
      entityId: uploadedRows[0]?.id,
      driverId: trip.driver_id,
      vehicleId: trip.vehicle_id,
      summary: `Uploaded ${uploadedRows.length} receipt(s) for ${trip.trip_code}`,
    });

    res.status(201).json({ receipts: uploadedRows });
  })
);

// Authenticated private file streaming (view inline or download)
router.get(
  '/:id/file',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const download = req.query.download === '1' || req.query.download === 'true';

    const r = await query<{
      id: number;
      driver_id: number;
      storage_key: string;
      storage_driver: string;
      original_filename: string;
      mime_type: string;
    }>(
      `SELECT id, driver_id, storage_key, storage_driver, original_filename, mime_type
       FROM trip_receipts WHERE id = $1`,
      [id]
    );
    const receipt = r.rows[0];
    if (!receipt) throw new HttpError(404, 'Receipt not found');

    if (req.user!.role === 'driver' && receipt.driver_id !== req.user!.driverId) {
      throw new HttpError(403, 'Forbidden: You cannot access another driver’s receipts');
    }

    const buffer = await getPrivateFileBuffer(receipt.storage_key, receipt.storage_driver);
    res.setHeader('Content-Type', receipt.mime_type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${download ? 'attachment' : 'inline'}; filename="${sanitizeOriginalFilename(receipt.original_filename)}"`
    );
    res.send(buffer);
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query<{ storage_key: string; storage_driver: string; original_filename: string }>(
      `DELETE FROM trip_receipts WHERE id = $1 RETURNING storage_key, storage_driver, original_filename`,
      [id]
    );
    if (r.rowCount === 0) throw new HttpError(404, 'Receipt not found');
    await deletePrivateFile(r.rows[0].storage_key, r.rows[0].storage_driver);
    await logAudit({
      req,
      action: 'DELETE_RECEIPT',
      entityType: 'trip_receipt',
      entityId: id,
      summary: `Deleted receipt ${r.rows[0].original_filename}`,
    });
    res.json({ message: 'Receipt deleted' });
  })
);

export default router;
