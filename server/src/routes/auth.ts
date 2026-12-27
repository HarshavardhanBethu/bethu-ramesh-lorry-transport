import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../db/index.js';
import {
  clearAuthCookie,
  requireAuth,
  requireOwner,
  setAuthCookie,
  signSessionToken,
} from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { logAudit } from '../utils/audit.js';
import { createNotification } from '../utils/notify.js';
import { emitRealtimeEvent } from '../utils/realtime.js';
import { config } from '../config.js';
import { withTransaction } from '../db/index.js';

const router = Router();

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username or mobile number is required').max(60),
  password: z.string().min(1, 'Password is required').max(200),
  expectedRole: z.enum(['owner', 'driver1', 'driver2', 'driver']).optional(),
});

const signupSchema = z
  .object({
    accountType: z.enum(['owner', 'driver1', 'driver2']),
    fullName: z.string().trim().min(2, 'Full name is required (min 2 characters)').max(120),
    phone: z
      .string()
      .trim()
      .regex(/^\d{10}$/, 'Enter a valid 10-digit mobile number'),
    username: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(50)
      .regex(
        /^[a-zA-Z0-9._-]+$/,
        'Username cannot contain spaces (use letters, numbers, ., _, or -)'
      ),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

async function getSetting(key: string, fallback: string): Promise<string> {
  try {
    const r = await query<{ value: string }>(`SELECT value FROM system_settings WHERE key = $1`, [key]);
    return r.rows[0]?.value ?? fallback;
  } catch {
    return fallback;
  }
}

router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    const [ownerRes, v1DriverRes, v2DriverRes, reqApproval] = await Promise.all([
      query<{ username: string; full_name: string }>(
        `SELECT username, full_name FROM users WHERE role = 'owner' LIMIT 1`
      ),
      query<{ username: string; full_name: string; is_active: boolean }>(
        `SELECT u.username, u.full_name, u.is_active
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         JOIN vehicles v ON v.id = d.assigned_vehicle_id
         WHERE v.registration_number = 'TS25T2139' LIMIT 1`
      ),
      query<{ username: string; full_name: string; is_active: boolean }>(
        `SELECT u.username, u.full_name, u.is_active
         FROM drivers d
         JOIN users u ON u.id = d.user_id
         JOIN vehicles v ON v.id = d.assigned_vehicle_id
         WHERE v.registration_number = 'TS20T2889' LIMIT 1`
      ),
      getSetting('require_driver_approval', 'false'),
    ]);

    const owner = ownerRes.rows[0] || null;
    const d1 = v1DriverRes.rows[0] || null;
    const d2 = v2DriverRes.rows[0] || null;

    res.json({
      demoMode: config.demoMode,
      storageDriver: config.storageDriver,
      realtimeEnabled: true,
      allowFirstOwnerSetup: !owner,
      requireDriverApproval: reqApproval === 'true',
      appName: 'Bethu Ramesh Lorry Transport',
      slots: {
        owner: {
          registered: Boolean(owner),
          username: owner?.username || null,
          fullName: owner?.full_name || 'Bethu Ramesh',
          subtitle: 'Owner / Admin',
        },
        driver1: {
          registered: Boolean(d1),
          active: Boolean(d1?.is_active),
          username: d1?.username || null,
          fullName: d1?.full_name || 'Driver 1',
          vehicleReg: 'TS25T2139',
        },
        driver2: {
          registered: Boolean(d2),
          active: Boolean(d2?.is_active),
          username: d2?.username || null,
          fullName: d2?.full_name || 'Driver 2',
          vehicleReg: 'TS20T2889',
        },
      },
    });
  })
);

// Role-aware Sign Up for Owner (first-time only), Driver 1 (TS25T2139), and Driver 2 (TS20T2889)
router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const data = signupSchema.parse(req.body);
    const cleanUsername = data.username.toLowerCase();

    const dup = await query<{ username: string; phone: string | null }>(
      `SELECT username, phone FROM users WHERE LOWER(username) = $1 OR (phone IS NOT NULL AND phone = $2) LIMIT 1`,
      [cleanUsername, data.phone]
    );
    if (dup.rowCount > 0) {
      if (dup.rows[0].username.toLowerCase() === cleanUsername) {
        throw new HttpError(409, 'Username already exists. Please choose another username.');
      }
      throw new HttpError(409, 'This 10-digit mobile number is already registered.');
    }

    const passwordHash = await bcrypt.hash(data.password, 12);

    // 1. OWNER REGISTRATION — allowed ONLY when no Owner exists yet (NO approval required!)
    if (data.accountType === 'owner') {
      const ownerCountRes = await query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'owner'`
      );
      if (Number(ownerCountRes.rows[0]?.cnt || 0) > 0) {
        await logAudit({
          req,
          username: cleanUsername,
          role: 'owner',
          action: 'SIGNUP_OWNER_BLOCKED',
          entityType: 'user',
          summary: `Blocked unauthorized attempt to register additional Owner account (${cleanUsername})`,
        });
        throw new HttpError(
          403,
          'An Owner account is already registered. Additional Owner accounts cannot be created publicly.'
        );
      }

      const ownerUser = await withTransaction(async (tx) => {
        // Ensure core vehicles TS25T2139 and TS20T2889 exist cleanly
        await tx.query(
          `INSERT INTO vehicles (registration_number, label, status, is_demo)
           VALUES ('TS25T2139', 'Lorry 1', 'active', FALSE)
           ON CONFLICT (registration_number) DO NOTHING`
        );
        await tx.query(
          `INSERT INTO vehicles (registration_number, label, status, is_demo)
           VALUES ('TS20T2889', 'Lorry 2', 'active', FALSE)
           ON CONFLICT (registration_number) DO NOTHING`
        );

        const r = await tx.query<{
          id: number;
          username: string;
          full_name: string;
          role: 'owner';
          phone: string;
          token_version: number;
          preferred_language: 'en' | 'te';
        }>(
          `INSERT INTO users (username, password_hash, full_name, role, phone, is_active, preferred_language)
           VALUES ($1, $2, $3, 'owner', $4, TRUE, 'en')
           RETURNING id, username, full_name, role, phone, token_version, preferred_language`,
          [cleanUsername, passwordHash, data.fullName, data.phone]
        );
        return r.rows[0];
      });

      const token = signSessionToken(ownerUser.id, 'owner', ownerUser.token_version);
      setAuthCookie(res, token);

      await logAudit({
        req,
        userId: ownerUser.id,
        username: ownerUser.username,
        role: 'owner',
        action: 'REGISTER_OWNER',
        entityType: 'user',
        entityId: ownerUser.id,
        summary: `Registered initial Owner account: ${ownerUser.full_name} (${ownerUser.phone})`,
      });

      res.status(201).json({
        mode: 'auto_login',
        message: 'Owner account created successfully! Opening Owner Dashboard...',
        token,
        user: {
          id: ownerUser.id,
          username: ownerUser.username,
          fullName: ownerUser.full_name,
          role: 'owner',
          phone: ownerUser.phone,
          preferredLanguage: ownerUser.preferred_language,
          driverId: null,
          vehicleId: null,
          vehicleReg: null,
        },
      });
      return;
    }

    // 2. DRIVER 1 (TS25T2139) or DRIVER 2 (TS20T2889) REGISTRATION
    const targetReg = data.accountType === 'driver1' ? 'TS25T2139' : 'TS20T2889';
    const targetCode = data.accountType === 'driver1' ? 'DRV-001' : 'DRV-002';
    const targetLabel = data.accountType === 'driver1' ? 'Lorry 1' : 'Lorry 2';

    const existingSlot = await query(
      `SELECT d.id FROM drivers d
       JOIN vehicles v ON v.id = d.assigned_vehicle_id
       WHERE v.registration_number = $1 LIMIT 1`,
      [targetReg]
    );
    if (existingSlot.rowCount > 0) {
      throw new HttpError(
        409,
        `${data.accountType === 'driver1' ? 'Driver 1' : 'Driver 2'} (${targetReg}) is already registered. Please sign in or ask the Owner to manage this account.`
      );
    }

    const requireApproval = (await getSetting('require_driver_approval', 'false')) === 'true';
    const isActive = !requireApproval;

    const created = await withTransaction(async (tx) => {
      const vRes = await tx.query<{ id: number }>(
        `INSERT INTO vehicles (registration_number, label, status, is_demo)
         VALUES ($1, $2, 'active', FALSE)
         ON CONFLICT (registration_number) DO UPDATE SET label = EXCLUDED.label
         RETURNING id`,
        [targetReg, targetLabel]
      );
      const vehicleId = vRes.rows[0].id;

      const uRes = await tx.query<{
        id: number;
        username: string;
        full_name: string;
        phone: string;
        token_version: number;
        preferred_language: 'en' | 'te';
      }>(
        `INSERT INTO users (username, password_hash, full_name, role, phone, is_active, preferred_language)
         VALUES ($1, $2, $3, 'driver', $4, $5, 'en')
         RETURNING id, username, full_name, phone, token_version, preferred_language`,
        [cleanUsername, passwordHash, data.fullName, data.phone, isActive]
      );
      const user = uRes.rows[0];

      // Ensure unique driver code even if DRV-001/002 was taken by a removed/other slot
      const codeTaken = await tx.query(`SELECT id FROM drivers WHERE driver_code = $1`, [targetCode]);
      const finalCode =
        codeTaken.rowCount === 0
          ? targetCode
          : `DRV-${String(Date.now()).slice(-4)}`;

      const dRes = await tx.query<{ id: number }>(
        `INSERT INTO drivers (user_id, driver_code, full_name, phone, assigned_vehicle_id, joining_date, status, is_demo)
         VALUES ($1, $2, $3, $4, $5, CURRENT_DATE, $6, FALSE)
         RETURNING id`,
        [user.id, finalCode, data.fullName, data.phone, vehicleId, isActive ? 'active' : 'inactive']
      );
      const driverId = dRes.rows[0].id;

      await tx.query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [driverId, vehicleId]);

      return { user, driverId, driverCode: finalCode, vehicleId };
    });

    await createNotification({
      type: requireApproval ? 'driver_signup_request' : 'driver_registered',
      titleEn: requireApproval
        ? `Approval Needed: ${data.fullName} (${targetReg})`
        : `Driver Registered: ${data.fullName} (${targetReg})`,
      titleTe: requireApproval
        ? `ఆమోదం అవసరం: ${data.fullName} (${targetReg})`
        : `డ్రైవర్ నమోదయ్యారు: ${data.fullName} (${targetReg})`,
      messageEn: requireApproval
        ? `${data.fullName} (${data.phone}) requested access for ${targetReg}. Approve in Settings & Security.`
        : `${data.fullName} (${data.phone}) registered for ${targetReg} and can now access their driver profile.`,
      messageTe: requireApproval
        ? `${data.fullName} (${data.phone}) ${targetReg} కోసం ఆమోదం కోరారు.`
        : `${data.fullName} (${data.phone}) ${targetReg} కోసం నమోదయ్యారు.`,
      severity: requireApproval ? 'warning' : 'success',
      entityType: 'user',
      entityId: created.user.id,
    });

    await logAudit({
      req,
      userId: created.user.id,
      username: cleanUsername,
      role: 'driver',
      action: requireApproval ? 'REGISTER_DRIVER_PENDING' : 'REGISTER_DRIVER',
      entityType: 'user',
      entityId: created.user.id,
      summary: `${data.accountType === 'driver1' ? 'Driver 1' : 'Driver 2'} (${targetReg}) registered by ${data.fullName} (${data.phone})${requireApproval ? ' — awaiting Owner approval' : ''}`,
    });

    if (requireApproval) {
      res.status(201).json({
        mode: 'pending_approval',
        message: `${data.accountType === 'driver1' ? 'Driver 1' : 'Driver 2'} registration submitted! Please wait for Owner approval in Settings & Security before signing in.`,
      });
      return;
    }

    const token = signSessionToken(created.user.id, 'driver', created.user.token_version);
    setAuthCookie(res, token);

    res.status(201).json({
      mode: 'auto_login',
      message: `Welcome ${data.fullName}! Your ${targetReg} driver account is ready.`,
      token,
      user: {
        id: created.user.id,
        username: created.user.username,
        fullName: created.user.full_name,
        role: 'driver',
        phone: created.user.phone,
        preferredLanguage: created.user.preferred_language,
        driverId: created.driverId,
        driverCode: created.driverCode,
        vehicleId: created.vehicleId,
        vehicleReg: targetReg,
        vehicleLabel: targetLabel,
      },
    });
  })
);

// Forgot Password request (notifies Owner in real time; never reveals account existence)
router.post(
  '/forgot-password',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      identifier: z.string().trim().min(3, 'Enter your username or 10-digit mobile number').max(60),
    });
    const { identifier } = schema.parse(req.body);

    const r = await query<{
      id: number;
      username: string;
      full_name: string;
      role: 'owner' | 'driver';
      phone: string | null;
    }>(
      `SELECT id, username, full_name, role, phone FROM users
       WHERE LOWER(username) = LOWER($1) OR (phone IS NOT NULL AND phone = $1)
       LIMIT 1`,
      [identifier]
    );
    const found = r.rows[0];

    await logAudit({
      req,
      userId: found?.id ?? null,
      username: found?.username ?? identifier,
      role: found?.role ?? null,
      action: 'PASSWORD_RESET_REQUESTED',
      entityType: 'user',
      entityId: found?.id ?? null,
      summary: `Password reset requested for "${identifier}"`,
    });

    if (found && found.role === 'driver') {
      await createNotification({
        type: 'password_reset_request',
        titleEn: `Password Reset Request: ${found.full_name}`,
        titleTe: `పాస్‌వర్డ్ రీసెట్ అభ్యర్థన: ${found.full_name}`,
        messageEn: `Driver ${found.full_name} (${found.username}) requested a password reset. Reset it in Settings & Security.`,
        messageTe: `డ్రైవర్ ${found.full_name} (${found.username}) పాస్‌వర్డ్ రీసెట్ కోరారు.`,
        severity: 'warning',
        entityType: 'user',
        entityId: found.id,
      });
    }

    res.json({
      message:
        'If this account exists: Drivers — a reset request was sent to the Owner (Bethu Ramesh). Owner — run "npm --prefix server run reset-owner-password -- <NewPass>" on the server for secure recovery.',
    });
  })
);

// Owner-only approval toggle
router.get(
  '/settings/approval',
  requireAuth,
  requireOwner,
  asyncHandler(async (_req, res) => {
    const val = await getSetting('require_driver_approval', 'false');
    res.json({ requireDriverApproval: val === 'true' });
  })
);

router.patch(
  '/settings/approval',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const schema = z.object({ requireDriverApproval: z.boolean() });
    const { requireDriverApproval } = schema.parse(req.body);
    await query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('require_driver_approval', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [requireDriverApproval ? 'true' : 'false']
    );
    await logAudit({
      req,
      action: 'UPDATE_APPROVAL_SETTING',
      entityType: 'system',
      summary: `Set driver signup approval requirement to ${requireDriverApproval ? 'ON' : 'OFF'}`,
    });
    res.json({ requireDriverApproval });
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password, expectedRole } = loginSchema.parse(req.body);
    const result = await query<{
      id: number;
      username: string;
      email: string | null;
      password_hash: string;
      full_name: string;
      role: 'owner' | 'driver';
      phone: string | null;
      is_active: boolean;
      token_version: number;
      preferred_language: 'en' | 'te';
      driver_id: number | null;
      driver_code: string | null;
      vehicle_id: number | null;
      registration_number: string | null;
      vehicle_label: string | null;
    }>(
      `SELECT u.id, u.username, u.email, u.password_hash, u.full_name, u.role, u.phone,
              u.is_active, u.token_version, u.preferred_language,
              d.id AS driver_id, d.driver_code, d.assigned_vehicle_id AS vehicle_id,
              v.registration_number, v.label AS vehicle_label
       FROM users u
       LEFT JOIN drivers d ON d.user_id = u.id
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       WHERE LOWER(u.username) = LOWER($1) OR (u.phone IS NOT NULL AND u.phone = $1)`,
      [username]
    );

    const user = result.rows[0];
    if (!user) {
      await logAudit({
        req,
        username,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        summary: `Failed login attempt for unknown account "${username}"`,
      });
      throw new HttpError(401, 'Invalid username/mobile number or password');
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      await logAudit({
        req,
        userId: user.id,
        username: user.username,
        role: user.role,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        summary: `Failed login attempt (wrong password) for ${user.username}`,
      });
      throw new HttpError(401, 'Invalid username/mobile number or password');
    }

    if (!user.is_active) {
      await logAudit({
        req,
        userId: user.id,
        username: user.username,
        role: user.role,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        summary: `Blocked login attempt for inactive/pending account ${user.username}`,
      });
      throw new HttpError(403, 'Account is disabled or awaiting Owner approval');
    }

    if (expectedRole === 'owner' && user.role !== 'owner') {
      await logAudit({
        req,
        userId: user.id,
        username: user.username,
        role: user.role,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        summary: `Role mismatch: ${user.username} tried to sign in as Owner`,
      });
      throw new HttpError(403, 'This account is a Driver account, not Owner. Select the correct role button.');
    }
    if (expectedRole === 'driver1' && user.registration_number !== 'TS25T2139') {
      throw new HttpError(403, 'This account is not assigned to Driver 1 (TS25T2139).');
    }
    if (expectedRole === 'driver2' && user.registration_number !== 'TS20T2889') {
      throw new HttpError(403, 'This account is not assigned to Driver 2 (TS20T2889).');
    }

    await query(`UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`, [user.id]);

    const token = signSessionToken(user.id, user.role, user.token_version);
    setAuthCookie(res, token);

    await logAudit({
      req,
      userId: user.id,
      username: user.username,
      role: user.role,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      summary: `${user.full_name} logged in`,
    });

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        phone: user.phone,
        preferredLanguage: user.preferred_language,
        driverId: user.driver_id,
        driverCode: user.driver_code,
        vehicleId: user.vehicle_id,
        vehicleReg: user.registration_number,
        vehicleLabel: user.vehicle_label,
      },
    });
  })
);

router.post(
  '/logout',
  requireAuth,
  asyncHandler(async (req, res) => {
    await logAudit({
      req,
      action: 'LOGOUT',
      entityType: 'user',
      entityId: req.user!.id,
      summary: `${req.user!.fullName} logged out`,
    });
    clearAuthCookie(res);
    res.json({ message: 'Logged out' });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const r = await query(
      `SELECT u.id, u.username, u.email, u.full_name AS "fullName", u.role, u.phone,
              u.preferred_language AS "preferredLanguage", u.last_login_at AS "lastLoginAt",
              d.id AS "driverId", d.driver_code AS "driverCode",
              d.assigned_vehicle_id AS "vehicleId",
              v.registration_number AS "vehicleReg", v.label AS "vehicleLabel"
       FROM users u
       LEFT JOIN drivers d ON d.user_id = u.id
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       WHERE u.id = $1`,
      [req.user!.id]
    );
    res.json({ user: r.rows[0] });
  })
);

router.patch(
  '/preferences',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      preferredLanguage: z.enum(['en', 'te']),
    });
    const { preferredLanguage } = schema.parse(req.body);
    await query(`UPDATE users SET preferred_language = $1, updated_at = NOW() WHERE id = $2`, [
      preferredLanguage,
      req.user!.id,
    ]);
    res.json({ preferredLanguage });
  })
);

// Self-service Edit Profile for ALL 3 accounts (Owner, Driver 1, Driver 2)
router.patch(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      username: z
        .string()
        .trim()
        .min(3)
        .max(50)
        .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, or hyphens')
        .optional(),
      phone: z.string().trim().min(8).max(20).optional().nullable(),
      email: z.string().trim().email().optional().or(z.literal('')).nullable(),
      preferredLanguage: z.enum(['en', 'te']).optional(),
    });
    const d = schema.parse(req.body);

    if (d.username) {
      const clash = await query(
        `SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2`,
        [d.username, req.user!.id]
      );
      if (clash.rowCount > 0) throw new HttpError(409, 'Username is already taken');
    }
    if (d.phone) {
      const phoneClash = await query(
        `SELECT id FROM users WHERE phone = $1 AND id <> $2`,
        [d.phone, req.user!.id]
      );
      if (phoneClash.rowCount > 0) throw new HttpError(409, 'Phone number is already linked to another account');
    }

    const updated = await withTransaction(async (tx) => {
      const sets: string[] = ['updated_at = NOW()'];
      const params: unknown[] = [];
      if (d.fullName !== undefined) {
        params.push(d.fullName);
        sets.push(`full_name = $${params.length}`);
      }
      if (d.username !== undefined) {
        params.push(d.username.toLowerCase());
        sets.push(`username = $${params.length}`);
      }
      if (d.phone !== undefined) {
        params.push(d.phone || null);
        sets.push(`phone = $${params.length}`);
      }
      if (d.email !== undefined) {
        params.push(d.email || null);
        sets.push(`email = $${params.length}`);
      }
      if (d.preferredLanguage !== undefined) {
        params.push(d.preferredLanguage);
        sets.push(`preferred_language = $${params.length}`);
      }
      params.push(req.user!.id);
      await tx.query(`UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}`, params);

      // Keep linked driver record in sync automatically
      if (req.user!.driverId && (d.fullName !== undefined || d.phone !== undefined)) {
        const dSets: string[] = ['updated_at = NOW()'];
        const dParams: unknown[] = [];
        if (d.fullName !== undefined) {
          dParams.push(d.fullName);
          dSets.push(`full_name = $${dParams.length}`);
        }
        if (d.phone !== undefined) {
          dParams.push(d.phone || null);
          dSets.push(`phone = $${dParams.length}`);
        }
        dParams.push(req.user!.driverId);
        await tx.query(`UPDATE drivers SET ${dSets.join(', ')} WHERE id = $${dParams.length}`, dParams);
      }

      const fresh = await tx.query(
        `SELECT u.id, u.username, u.email, u.full_name AS "fullName", u.role, u.phone,
                u.preferred_language AS "preferredLanguage",
                d.id AS "driverId", d.driver_code AS "driverCode",
                d.assigned_vehicle_id AS "vehicleId",
                v.registration_number AS "vehicleReg", v.label AS "vehicleLabel"
         FROM users u
         LEFT JOIN drivers d ON d.user_id = u.id
         LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
         WHERE u.id = $1`,
        [req.user!.id]
      );
      return fresh.rows[0];
    });

    await logAudit({
      req,
      action: 'UPDATE_PROFILE',
      entityType: 'user',
      entityId: req.user!.id,
      summary: `${updated.fullName} updated their profile details`,
    });
    emitRealtimeEvent({
      type: 'system:mode',
      driverId: req.user!.driverId,
      summary: `Profile updated: ${updated.fullName}`,
    });

    res.json({ user: updated });
  })
);

router.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(8).max(128),
    });
    const { currentPassword, newPassword } = schema.parse(req.body);
    const r = await query<{ password_hash: string; token_version: number }>(
      `SELECT password_hash, token_version FROM users WHERE id = $1`,
      [req.user!.id]
    );
    const ok = await bcrypt.compare(currentPassword, r.rows[0].password_hash);
    if (!ok) {
      throw new HttpError(400, 'Current password is incorrect');
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    const newVersion = r.rows[0].token_version + 1;
    await query(
      `UPDATE users SET password_hash = $1, token_version = $2, updated_at = NOW() WHERE id = $3`,
      [newHash, newVersion, req.user!.id]
    );
    const token = signSessionToken(req.user!.id, req.user!.role, newVersion);
    setAuthCookie(res, token);
    await logAudit({
      req,
      action: 'CHANGE_PASSWORD',
      entityType: 'user',
      entityId: req.user!.id,
      summary: 'User changed account password and rotated session token',
    });
    res.json({ message: 'Password updated successfully', token });
  })
);

// Owner-only: Manage user accounts & permissions
router.get(
  '/users',
  requireAuth,
  requireOwner,
  asyncHandler(async (_req, res) => {
    const r = await query(
      `SELECT u.id, u.username, u.email, u.full_name, u.role, u.phone, u.is_active,
              u.preferred_language, u.last_login_at, u.created_at,
              d.id AS driver_id, d.driver_code, v.registration_number AS vehicle_reg, v.label AS vehicle_label
       FROM users u
       LEFT JOIN drivers d ON d.user_id = u.id
       LEFT JOIN vehicles v ON v.id = d.assigned_vehicle_id
       ORDER BY u.role DESC, u.id ASC`
    );
    res.json({ users: r.rows });
  })
);

router.patch(
  '/users/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const schema = z.object({
      fullName: z.string().trim().min(2).max(120).optional(),
      phone: z.string().trim().max(30).optional().nullable(),
      isActive: z.boolean().optional(),
      resetPassword: z.string().min(8).max(128).optional(),
    });
    const data = schema.parse(req.body);
    if (id === req.user!.id && data.isActive === false) {
      throw new HttpError(400, 'Owner cannot deactivate their own account');
    }

    const sets: string[] = ['updated_at = NOW()'];
    const params: unknown[] = [];
    if (data.fullName !== undefined) {
      params.push(data.fullName);
      sets.push(`full_name = $${params.length}`);
    }
    if (data.phone !== undefined) {
      params.push(data.phone);
      sets.push(`phone = $${params.length}`);
    }
    if (data.isActive !== undefined) {
      params.push(data.isActive);
      sets.push(`is_active = $${params.length}`);
      if (!data.isActive) {
        sets.push(`token_version = token_version + 1`);
      }
    }
    if (data.resetPassword) {
      const hash = await bcrypt.hash(data.resetPassword, 12);
      params.push(hash);
      sets.push(`password_hash = $${params.length}`);
      sets.push(`token_version = token_version + 1`);
    }
    params.push(id);
    const r = await query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, username, full_name, role, phone, is_active`,
      params
    );
    if (r.rowCount === 0) throw new HttpError(404, 'User not found');

    // Keep linked driver status in sync when Owner enables/disables account
    if (data.isActive !== undefined) {
      await query(
        `UPDATE drivers SET status = $1, updated_at = NOW() WHERE user_id = $2`,
        [data.isActive ? 'active' : 'inactive', id]
      );
    }

    await logAudit({
      req,
      action: 'UPDATE_USER',
      entityType: 'user',
      entityId: id,
      summary: `Updated user account ${r.rows[0].username}${data.resetPassword ? ' (password reset)' : ''}`,
    });
    res.json({ user: r.rows[0] });
  })
);

router.post(
  '/users/:id/revoke-sessions',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const r = await query(
      `UPDATE users SET token_version = token_version + 1, updated_at = NOW() WHERE id = $1 RETURNING username`,
      [id]
    );
    if (r.rowCount === 0) throw new HttpError(404, 'User not found');
    await logAudit({
      req,
      action: 'REVOKE_SESSIONS',
      entityType: 'user',
      entityId: id,
      summary: `Revoked all active sessions for ${r.rows[0].username}`,
    });
    res.json({ message: 'Sessions revoked' });
  })
);

// Owner-only: delete/reject a pending/inactive driver signup account with no trips
router.delete(
  '/users/:id',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const uRes = await query<{ id: number; username: string; role: string }>(
      `SELECT id, username, role FROM users WHERE id = $1`,
      [id]
    );
    const target = uRes.rows[0];
    if (!target) throw new HttpError(404, 'User not found');
    if (target.role === 'owner') throw new HttpError(400, 'Cannot delete owner account');

    await withTransaction(async (tx) => {
      await tx.query(`DELETE FROM notifications WHERE entity_type = 'user' AND entity_id = $1`, [id]);
      await tx.query(`DELETE FROM drivers WHERE user_id = $1`, [id]);
      await tx.query(`DELETE FROM users WHERE id = $1`, [id]);
    });

    await logAudit({
      req,
      action: 'DELETE_USER',
      entityType: 'user',
      entityId: id,
      summary: `Deleted/rejected driver account ${target.username}`,
    });
    res.json({ message: 'Account removed' });
  })
);

export default router;
