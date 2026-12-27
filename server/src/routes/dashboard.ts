import { Router } from 'express';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { resolveDateRange } from '../utils/dateFilter.js';
import { calculatePnL } from './pnl.js';

const router = Router();

// Owner-only comprehensive dashboard (12 KPIs + 7 charts)
router.get(
  '/owner',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const range = resolveDateRange(req.query as Record<string, unknown>);
    const pnl = await calculatePnL(range.startDate, range.endDate);

    const vehiclesCountRes = await query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM vehicles WHERE status <> 'inactive'`
    );
    const tripsStats = await query<{
      total_loads: number;
      completed_trips: number;
      pending_trips: number;
      pending_payment_amount: number;
    }>(
      `SELECT
         COUNT(*)::int AS total_loads,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_trips,
         COUNT(*) FILTER (WHERE status NOT IN ('completed', 'cancelled'))::int AS pending_trips,
         COALESCE(SUM(remaining_payment) FILTER (WHERE status <> 'cancelled'), 0)::float8 AS pending_payment_amount
       FROM trips
       WHERE trip_date BETWEEN $1 AND $2`,
      [range.startDate, range.endDate]
    );

    // Monthly series (last 6 months) for charts
    const monthlyCharts = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
      const s = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
      const e = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
      const label = start.toLocaleString('en-IN', { month: 'short', year: '2-digit' });
      const m = await calculatePnL(s, e);
      monthlyCharts.push({
        month: label,
        income: m.combined.revenue,
        expenses: m.combined.totalOperatingExpenses,
        diesel: m.combined.diesel,
        fastag: m.combined.fastag,
        profit: m.combined.operatingProfit,
      });
    }

    const expiringDocs = await query(
      `SELECT d.id, d.document_name, d.doc_type, d.expiry_date, v.registration_number,
              (d.expiry_date - CURRENT_DATE)::int AS days_left
       FROM vehicle_documents d
       JOIN vehicles v ON v.id = d.vehicle_id
       WHERE d.expiry_date IS NOT NULL AND (d.expiry_date - CURRENT_DATE) <= 30
       ORDER BY d.expiry_date ASC
       LIMIT 6`
    );

    const recentReceipts = await query(
      `SELECT r.id, r.category, r.original_filename, r.mime_type, r.uploaded_at,
              t.trip_code, v.registration_number AS vehicle_reg, u.full_name AS uploader_name
       FROM trip_receipts r
       JOIN trips t ON t.id = r.trip_id
       JOIN vehicles v ON v.id = r.vehicle_id
       JOIN users u ON u.id = r.uploaded_by
       ORDER BY r.uploaded_at DESC LIMIT 6`
    );

    const recentTrips = await query(
      `SELECT t.id, t.trip_code, t.trip_date, t.loading_location, t.unloading_location,
              t.material, t.freight_amount, t.remaining_payment, t.status,
              v.registration_number AS vehicle_reg, d.full_name AS driver_name,
              (SELECT COUNT(*)::int FROM trip_receipts r WHERE r.trip_id = t.id) AS receipt_count
       FROM trips t
       JOIN vehicles v ON v.id = t.vehicle_id
       JOIN drivers d ON d.id = t.driver_id
       ORDER BY t.trip_date DESC, t.id DESC
       LIMIT 6`
    );

    res.json({
      range,
      kpis: {
        totalLorries: vehiclesCountRes.rows[0]?.cnt || 0,
        totalMonthlyLoads: tripsStats.rows[0]?.total_loads || 0,
        completedTrips: tripsStats.rows[0]?.completed_trips || 0,
        pendingTrips: tripsStats.rows[0]?.pending_trips || 0,
        pendingPaymentAmount: tripsStats.rows[0]?.pending_payment_amount || 0,
        totalRevenue: pnl.combined.revenue,
        totalExpenses: pnl.combined.totalOperatingExpenses,
        dieselExpenses: pnl.combined.diesel,
        fastagExpenses: pnl.combined.fastag,
        driverSalaries: pnl.combined.driverSalary,
        tripAllowances: pnl.combined.tripAllowances,
        maintenanceExpenses: pnl.combined.maintenance,
        netOperatingProfit: pnl.combined.operatingProfit,
        nonOperatingAdjustments: pnl.combined.totalAdjustments,
        accountingNetProfit: pnl.combined.accountingNetProfit,
      },
      charts: {
        monthly: monthlyCharts,
        lorryComparison: pnl.byVehicle.map((v) => ({
          name: `${v.registrationNumber}`,
          label: v.label,
          revenue: v.revenue,
          expenses: v.totalOperatingExpenses,
          diesel: v.diesel,
          fastag: v.fastag,
          profit: v.operatingProfit,
        })),
      },
      expiringDocs: expiringDocs.rows,
      recentReceipts: recentReceipts.rows,
      recentTrips: recentTrips.rows,
    });
  })
);

// Driver personal dashboard (strictly NO company profit, revenue, or other driver data)
router.get(
  '/driver',
  requireAuth,
  asyncHandler(async (req, res) => {
    const driverId = req.user!.driverId;
    const vehicleId = req.user!.vehicleId;

    const vehicle = await query(
      `SELECT id, registration_number, label, make_model, capacity_tons, current_odometer, status
       FROM vehicles WHERE id = $1`,
      [vehicleId]
    );

    const tripStats = await query(
      `SELECT
         COUNT(*)::int AS total_trips,
         COUNT(*) FILTER (WHERE status = 'completed')::int AS completed_trips,
         COUNT(*) FILTER (WHERE status NOT IN ('completed','cancelled'))::int AS active_trips,
         COALESCE(SUM(trip_allowance) FILTER (WHERE DATE_TRUNC('month', trip_date) = DATE_TRUNC('month', CURRENT_DATE)), 0)::float8 AS month_allowances
       FROM trips
       WHERE driver_id = $1`,
      [driverId]
    );

    const receiptCount = await query<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM trip_receipts WHERE driver_id = $1`,
      [driverId]
    );

    const recentTrips = await query(
      `SELECT t.id, t.trip_code, t.trip_date, t.loading_location, t.unloading_location,
              t.material, t.quantity, t.quantity_unit, t.trip_allowance, t.status, t.customer_name,
              (SELECT COUNT(*)::int FROM trip_receipts r WHERE r.trip_id = t.id) AS receipt_count
       FROM trips t
       WHERE t.driver_id = $1
       ORDER BY t.trip_date DESC, t.id DESC
       LIMIT 6`,
      [driverId]
    );

    const latestSalary = await query(
      `SELECT salary_month, fixed_salary, trip_allowances, incentives, deductions,
              total_salary, advance_payments, amount_paid, outstanding_balance, status
       FROM salary_records
       WHERE driver_id = $1
       ORDER BY salary_month DESC LIMIT 1`,
      [driverId]
    );

    res.json({
      vehicle: vehicle.rows[0] || null,
      stats: {
        ...tripStats.rows[0],
        receiptsUploaded: receiptCount.rows[0]?.cnt || 0,
      },
      recentTrips: recentTrips.rows,
      latestSalary: latestSalary.rows[0] || null,
    });
  })
);

export default router;
