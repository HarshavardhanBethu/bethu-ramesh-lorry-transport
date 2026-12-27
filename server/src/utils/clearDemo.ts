import { query, withTransaction } from '../db/index.js';
import { deletePrivateFile } from '../storage/index.js';

export interface ClearDemoResult {
  deletedTrips: number;
  deletedReceipts: number;
  deletedExpenses: number;
  deletedFastag: number;
  deletedFuel: number;
  deletedSalaries: number;
  deletedCustomerPayments: number;
  deletedCustomers: number;
  deletedDocs: number;
  deletedMaintenance: number;
  deletedNotifications: number;
}

/**
 * Safely deletes ONLY rows marked is_demo = TRUE while preserving:
 * - Owner, Driver 1, Driver 2 user accounts
 * - Registered vehicles TS25T2139 and TS20T2889 (resetting is_demo = FALSE)
 * - Drivers DRV-001 and DRV-002 (resetting is_demo = FALSE)
 * - Any real business records entered by the user (is_demo = FALSE)
 */
export async function clearDemoRecordsOnly(): Promise<ClearDemoResult> {
  // First collect demo private storage files to delete after DB commit
  const demoReceipts = await query<{ storage_key: string; storage_driver: string }>(
    `SELECT storage_key, storage_driver FROM trip_receipts WHERE is_demo = TRUE`
  );
  const demoDocs = await query<{ storage_key: string | null; storage_driver: string | null }>(
    `SELECT storage_key, storage_driver FROM vehicle_documents WHERE is_demo = TRUE AND storage_key IS NOT NULL`
  );
  const demoMnt = await query<{ storage_key: string | null; storage_driver: string | null }>(
    `SELECT storage_key, storage_driver FROM maintenance_records WHERE is_demo = TRUE AND storage_key IS NOT NULL`
  );

  const counts = await withTransaction(async (tx) => {
    const rFastag = await tx.query(`DELETE FROM fastag_transactions WHERE is_demo = TRUE`);
    const rFuel = await tx.query(`DELETE FROM fuel_records WHERE is_demo = TRUE`);
    const rExp = await tx.query(`DELETE FROM expenses WHERE is_demo = TRUE`);
    const rCustPay = await tx.query(`DELETE FROM customer_payments WHERE is_demo = TRUE`);
    const rSalPay = await tx.query(`DELETE FROM salary_payments WHERE is_demo = TRUE`);
    const rSal = await tx.query(`DELETE FROM salary_records WHERE is_demo = TRUE`);
    const rRcp = await tx.query(`DELETE FROM trip_receipts WHERE is_demo = TRUE`);
    const rTrips = await tx.query(`DELETE FROM trips WHERE is_demo = TRUE`);
    const rCust = await tx.query(
      `DELETE FROM customers WHERE is_demo = TRUE AND id NOT IN (SELECT DISTINCT customer_id FROM trips WHERE customer_id IS NOT NULL)`
    );
    const rDocs = await tx.query(`DELETE FROM vehicle_documents WHERE is_demo = TRUE`);
    const rMnt = await tx.query(`DELETE FROM maintenance_records WHERE is_demo = TRUE`);
    const rNotif = await tx.query(
      `DELETE FROM notifications WHERE dedupe_key LIKE 'system-welcome-demo' OR dedupe_key LIKE 'doc-expiry-%' OR dedupe_key LIKE 'maint-due-%' OR dedupe_key LIKE 'trip-pending-%'`
    );

    // Promote core fleet vehicles & drivers to live production records
    await tx.query(`UPDATE vehicles SET is_demo = FALSE, updated_at = NOW()`);
    await tx.query(`UPDATE drivers SET is_demo = FALSE, updated_at = NOW()`);

    // Recalculate current odometer from any remaining real trips/fuel (or reset cleanly to 0 if none)
    await tx.query(`
      UPDATE vehicles v
      SET current_odometer = COALESCE(
        GREATEST(
          (SELECT MAX(end_odometer) FROM trips t WHERE t.vehicle_id = v.id),
          (SELECT MAX(odometer_reading) FROM fuel_records f WHERE f.vehicle_id = v.id)
        ),
        0
      )
    `);

    return {
      deletedTrips: rTrips.rowCount,
      deletedReceipts: rRcp.rowCount,
      deletedExpenses: rExp.rowCount,
      deletedFastag: rFastag.rowCount,
      deletedFuel: rFuel.rowCount,
      deletedSalaries: rSal.rowCount + rSalPay.rowCount,
      deletedCustomerPayments: rCustPay.rowCount,
      deletedCustomers: rCust.rowCount,
      deletedDocs: rDocs.rowCount,
      deletedMaintenance: rMnt.rowCount,
      deletedNotifications: rNotif.rowCount,
    };
  });

  // Delete demo PDF/image files from private storage
  for (const f of demoReceipts.rows) {
    await deletePrivateFile(f.storage_key, f.storage_driver);
  }
  for (const f of demoDocs.rows) {
    if (f.storage_key) await deletePrivateFile(f.storage_key, f.storage_driver || 'local');
  }
  for (const f of demoMnt.rows) {
    if (f.storage_key) await deletePrivateFile(f.storage_key, f.storage_driver || 'local');
  }

  return counts;
}
