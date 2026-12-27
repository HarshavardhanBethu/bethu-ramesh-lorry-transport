import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { execSql, query } from './index.js';
import { seedDemoDataIfEmpty } from './seed.js';
import { ensurePrivateUploadDir } from '../storage/index.js';
import { scanExpiryAndMaintenanceAlerts } from '../utils/notify.js';

async function bootstrapCleanProductionFleet(): Promise<void> {
  const ownerPassword = process.env.INITIAL_OWNER_PASSWORD?.trim();
  if (!ownerPassword) {
    console.warn(
      '[DB] No owner account exists. Set INITIAL_OWNER_PASSWORD (for clean live setup) or SEED_DEMO_DATA=true.'
    );
    return;
  }

  const ownerUsername = (process.env.INITIAL_OWNER_USERNAME || 'owner').trim().toLowerCase();
  const ownerHash = await bcrypt.hash(ownerPassword, 12);

  await query(
    `INSERT INTO users (username, password_hash, full_name, role, preferred_language)
     VALUES ($1, $2, 'Bethu Ramesh', 'owner', 'en')
     ON CONFLICT (username) DO NOTHING`,
    [ownerUsername, ownerHash]
  );

  const v1 = await query<{ id: number }>(
    `INSERT INTO vehicles (registration_number, label, status, is_demo)
     VALUES ('TS25T2139', 'Lorry 1', 'active', FALSE)
     ON CONFLICT (registration_number) DO UPDATE SET is_demo = FALSE
     RETURNING id`
  );
  const v2 = await query<{ id: number }>(
    `INSERT INTO vehicles (registration_number, label, status, is_demo)
     VALUES ('TS20T2889', 'Lorry 2', 'active', FALSE)
     ON CONFLICT (registration_number) DO UPDATE SET is_demo = FALSE
     RETURNING id`
  );

  const d1Pwd = process.env.INITIAL_DRIVER1_PASSWORD?.trim();
  if (d1Pwd) {
    const hash = await bcrypt.hash(d1Pwd, 12);
    const u1 = await query<{ id: number }>(
      `INSERT INTO users (username, password_hash, full_name, role, preferred_language)
       VALUES ('driver1', $1, 'Driver 1', 'driver', 'te')
       ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [hash]
    );
    const d1 = await query<{ id: number }>(
      `INSERT INTO drivers (user_id, driver_code, full_name, assigned_vehicle_id, status, is_demo)
       VALUES ($1, 'DRV-001', 'Driver 1', $2, 'active', FALSE)
       ON CONFLICT (user_id) DO UPDATE SET assigned_vehicle_id = $2
       RETURNING id`,
      [u1.rows[0].id, v1.rows[0].id]
    );
    await query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [
      d1.rows[0].id,
      v1.rows[0].id,
    ]);
  }

  const d2Pwd = process.env.INITIAL_DRIVER2_PASSWORD?.trim();
  if (d2Pwd) {
    const hash = await bcrypt.hash(d2Pwd, 12);
    const u2 = await query<{ id: number }>(
      `INSERT INTO users (username, password_hash, full_name, role, preferred_language)
       VALUES ('driver2', $1, 'Driver 2', 'driver', 'en')
       ON CONFLICT (username) DO UPDATE SET full_name = EXCLUDED.full_name
       RETURNING id`,
      [hash]
    );
    const d2 = await query<{ id: number }>(
      `INSERT INTO drivers (user_id, driver_code, full_name, assigned_vehicle_id, status, is_demo)
       VALUES ($1, 'DRV-002', 'Driver 2', $2, 'active', FALSE)
       ON CONFLICT (user_id) DO UPDATE SET assigned_vehicle_id = $2
       RETURNING id`,
      [u2.rows[0].id, v2.rows[0].id]
    );
    await query(`UPDATE vehicles SET assigned_driver_id = $1 WHERE id = $2`, [
      d2.rows[0].id,
      v2.rows[0].id,
    ]);
  }

  console.log('[DB] Bootstrapped clean live accounts & lorries TS25T2139 / TS20T2889 (no demo data).');
}

export async function initializeDatabase(): Promise<void> {
  ensurePrivateUploadDir();
  const schemaPath = path.join(config.serverRoot, 'db', 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
  await execSql(schemaSql);
  console.log('[DB] Schema verified (16 tables ready).');

  // Migrate legacy TG vehicle registration numbers to TS safely (preserving all linked trips & drivers)
  await query(
    `UPDATE vehicles SET registration_number = 'TS25T2139', updated_at = NOW()
     WHERE registration_number = 'TG25T2139'
       AND NOT EXISTS (SELECT 1 FROM vehicles WHERE registration_number = 'TS25T2139')`
  );
  await query(
    `UPDATE vehicles SET registration_number = 'TS20T2889', updated_at = NOW()
     WHERE registration_number = 'TG20T2889'
       AND NOT EXISTS (SELECT 1 FROM vehicles WHERE registration_number = 'TS20T2889')`
  );

  if (config.seedDemoData) {
    await seedDemoDataIfEmpty();
  }

  const owners = await query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM users WHERE role = 'owner'`
  );
  if (Number(owners.rows[0]?.cnt || 0) === 0) {
    await bootstrapCleanProductionFleet();
  }

  await scanExpiryAndMaintenanceAlerts();
}
