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
import { scanExpiryAndMaintenanceAlerts } from '../utils/notify.js';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadBytes },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TYPES[file.mimetype]) {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
      return;
    }
    cb(null, true);
  },
});

const DOC_TYPES = [
  'rc', 'insurance', 'fitness_certificate', 'puc',
  'national_permit', 'state_permit', 'road_tax', 'other',
] as const;

router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.user!.role === 'driver') {
      params.push(req.user!.vehicleId);
      conditions.push(`d.vehicle_id = $${params.length}`);
    } else if (req.query.vehicleId) {
      params.push(Number(req.query.vehicleId));
      conditions.push(`d.vehicle_id = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT d.*, v.registration_number AS vehicle_reg, v.label AS vehicle_label,
              CASE WHEN d.expiry_date IS NOT NULL THEN (d.expiry_date - CURRENT_DATE)::int ELSE NULL END AS days_left
       FROM vehicle_documents d
       JOIN vehicles v ON v.id = d.vehicle_id
       ${where}
       ORDER BY d.expiry_date ASC NULLS LAST, d.id DESC`,
      params
    );
    res.json({ documents: r.rows });
  })
);

router.post(
  '/',
  requireAuth,
  requireOwner,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      vehicleId: z.coerce.number().int().positive(),
      docType: z.enum(DOC_TYPES),
      documentName: z.string().trim().min(1).max(160),
      documentNumber: z.string().trim().max(100).optional().nullable(),
      issueDate: z.string().optional().nullable(),
      expiryDate: z.string().optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
    });
    const d = schema.parse(req.body);
    let stored = null;
    let safeName = null;
    if (req.file) {
      safeName = sanitizeOriginalFilename(req.file.originalname);
      stored = await putPrivateFile(req.file.buffer, req.file.mimetype, safeName, 'doc');
    }
    const r = await query(
      `INSERT INTO vehicle_documents (
        vehicle_id, doc_type, document_name, document_number, issue_date, expiry_date,
        storage_key, storage_driver, original_filename, mime_type, file_size_bytes, notes, uploaded_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [
        d.vehicleId,
        d.docType,
        d.documentName,
        d.documentNumber || null,
        d.issueDate || null,
        d.expiryDate || null,
        stored?.storageKey || null,
        stored?.storageDriver || null,
        safeName,
        req.file?.mimetype || null,
        stored?.sizeBytes || null,
        d.notes || null,
        req.user!.id,
      ]
    );
    await scanExpiryAndMaintenanceAlerts();
    await logAudit({
      req,
      action: 'CREATE_DOCUMENT',
      entityType: 'vehicle_document',
      entityId: r.rows[0].id,
      summary: `Uploaded document ${d.documentName} (${d.docType})`,
    });
    res.status(201).json({ document: r.rows[0] });
  })
);

router.get(
  '/:id/file',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`SELECT * FROM vehicle_documents WHERE id = $1`, [id]);
    const doc = r.rows[0];
    if (!doc || !doc.storage_key) throw new HttpError(404, 'Document file not found');
    if (req.user!.role === 'driver' && doc.vehicle_id !== req.user!.vehicleId) {
      throw new HttpError(403, 'Forbidden');
    }
    const buf = await getPrivateFileBuffer(doc.storage_key, doc.storage_driver);
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${sanitizeOriginalFilename(doc.original_filename || 'document')}"`
    );
    res.send(buf);
  })
);

router.delete(
  '/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM vehicle_documents WHERE id = $1 RETURNING storage_key, storage_driver`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Document not found');
    if (r.rows[0].storage_key) await deletePrivateFile(r.rows[0].storage_key, r.rows[0].storage_driver);
    res.json({ message: 'Deleted' });
  })
);

// Maintenance Register
router.get(
  '/maintenance',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (req.user!.role === 'driver') {
      params.push(req.user!.vehicleId);
      conditions.push(`m.vehicle_id = $${params.length}`);
    } else if (req.query.vehicleId) {
      params.push(Number(req.query.vehicleId));
      conditions.push(`m.vehicle_id = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const r = await query(
      `SELECT m.*, v.registration_number AS vehicle_reg, v.label AS vehicle_label
       FROM maintenance_records m
       JOIN vehicles v ON v.id = m.vehicle_id
       ${where}
       ORDER BY m.service_date DESC, m.id DESC`,
      params
    );
    res.json({ records: r.rows });
  })
);

router.post(
  '/maintenance',
  requireAuth,
  requireOwner,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    const schema = z.object({
      vehicleId: z.coerce.number().int().positive(),
      serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      odometerReading: z.coerce.number().min(0).optional().nullable(),
      workPerformed: z.string().trim().min(1).max(600),
      garageName: z.string().trim().max(160).optional().nullable(),
      garageContact: z.string().trim().max(40).optional().nullable(),
      repairCost: z.coerce.number().min(0).default(0),
      nextServiceDate: z.string().optional().nullable(),
      nextServiceOdometer: z.coerce.number().min(0).optional().nullable(),
      notes: z.string().trim().max(500).optional().nullable(),
    });
    const d = schema.parse(req.body);
    let stored = null;
    let safeName = null;
    if (req.file) {
      safeName = sanitizeOriginalFilename(req.file.originalname);
      stored = await putPrivateFile(req.file.buffer, req.file.mimetype, safeName, 'mnt');
    }
    const r = await query(
      `INSERT INTO maintenance_records (
        vehicle_id, service_date, odometer_reading, work_performed, garage_name,
        garage_contact, repair_cost, next_service_date, next_service_odometer,
        storage_key, storage_driver, original_filename, mime_type, file_size_bytes, notes, entered_by
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING *`,
      [
        d.vehicleId, d.serviceDate, d.odometerReading ?? null, d.workPerformed,
        d.garageName || null, d.garageContact || null, d.repairCost,
        d.nextServiceDate || null, d.nextServiceOdometer ?? null,
        stored?.storageKey || null, stored?.storageDriver || null, safeName,
        req.file?.mimetype || null, stored?.sizeBytes || null, d.notes || null, req.user!.id,
      ]
    );
    await scanExpiryAndMaintenanceAlerts();
    await logAudit({
      req,
      action: 'CREATE_MAINTENANCE',
      entityType: 'maintenance_record',
      entityId: r.rows[0].id,
      summary: `Logged maintenance ₹${d.repairCost}: ${d.workPerformed}`,
    });
    res.status(201).json({ record: r.rows[0] });
  })
);

router.get(
  '/maintenance/:id/file',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`SELECT * FROM maintenance_records WHERE id = $1`, [id]);
    const rec = r.rows[0];
    if (!rec || !rec.storage_key) throw new HttpError(404, 'Bill file not found');
    if (req.user!.role === 'driver' && rec.vehicle_id !== req.user!.vehicleId) {
      throw new HttpError(403, 'Forbidden');
    }
    const buf = await getPrivateFileBuffer(rec.storage_key, rec.storage_driver);
    res.setHeader('Content-Type', rec.mime_type || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeOriginalFilename(rec.original_filename || 'bill')}"`);
    res.send(buf);
  })
);

router.delete(
  '/maintenance/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(`DELETE FROM maintenance_records WHERE id = $1 RETURNING storage_key, storage_driver`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, 'Record not found');
    if (r.rows[0].storage_key) await deletePrivateFile(r.rows[0].storage_key, r.rows[0].storage_driver);
    res.json({ message: 'Deleted' });
  })
);

export default router;
