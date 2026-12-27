import { connectDb, closeDb, query, withTransaction } from '../db/index.js';
import { initializeDatabase } from '../db/init.js';

/**
 * Cleanly removes ONLY placeholder accounts when no real business trips/records exist,
 * preserving vehicles TS25T2139 and TS20T2889 so the Owner, Driver 1, and Driver 2
 * can complete real first-time registration through the Sign Up page.
 */
async function main() {
  await connectDb();
  await initializeDatabase();

  const tripCount = await query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM trips`);
  const receiptCount = await query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM trip_receipts`);
  if (Number(tripCount.rows[0].cnt) > 0 || Number(receiptCount.rows[0].cnt) > 0) {
    console.error('[Reset Accounts] Aborting: real trips or receipts exist. Use --force only if you are sure.');
    if (!process.argv.includes('--force')) {
      await closeDb();
      process.exit(1);
    }
  }

  await withTransaction(async (tx) => {
    await tx.query(`UPDATE vehicles SET assigned_driver_id = NULL, is_demo = FALSE`);
    await tx.query(`DELETE FROM notifications`);
    await tx.query(`DELETE FROM drivers`);
    await tx.query(`DELETE FROM users`);
    await tx.query(
      `INSERT INTO vehicles (registration_number, label, status, is_demo)
       VALUES ('TS25T2139', 'Lorry 1', 'active', FALSE)
       ON CONFLICT (registration_number) DO UPDATE SET assigned_driver_id = NULL, is_demo = FALSE`
    );
    await tx.query(
      `INSERT INTO vehicles (registration_number, label, status, is_demo)
       VALUES ('TS20T2889', 'Lorry 2', 'active', FALSE)
       ON CONFLICT (registration_number) DO UPDATE SET assigned_driver_id = NULL, is_demo = FALSE`
    );
    await tx.query(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ('require_driver_approval', 'false', NOW())
       ON CONFLICT (key) DO UPDATE SET value = 'false', updated_at = NOW()`
    );
  });

  await closeDb();
  console.log('[Reset Accounts] Clean first-time setup ready! Owner, Driver 1 (TS25T2139), and Driver 2 (TS20T2889) can now register fresh on the Sign Up page.');
}

main().catch((err) => {
  console.error('[Reset Accounts] Failed:', err);
  process.exit(1);
});
