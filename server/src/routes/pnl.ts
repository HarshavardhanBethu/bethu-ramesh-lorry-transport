import { Router } from 'express';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { resolveDateRange } from '../utils/dateFilter.js';

const router = Router();

export async function calculatePnL(startDate: string, endDate: string) {
  const vehiclesRes = await query<{
    id: number;
    registration_number: string;
    label: string;
    monthly_emi_principal: number;
    monthly_depreciation: number;
  }>(
    `SELECT id, registration_number, label, monthly_emi_principal::float8, monthly_depreciation::float8
     FROM vehicles ORDER BY id ASC`
  );

  const revenueRes = await query<{ vehicle_id: number; revenue: number; allowances: number; trips: number }>(
    `SELECT vehicle_id,
            COALESCE(SUM(freight_amount), 0)::float8 AS revenue,
            COALESCE(SUM(trip_allowance), 0)::float8 AS allowances,
            COUNT(*)::int AS trips
     FROM trips
     WHERE trip_date BETWEEN $1 AND $2 AND status <> 'cancelled'
     GROUP BY vehicle_id`,
    [startDate, endDate]
  );

  const fuelRes = await query<{ vehicle_id: number; diesel: number }>(
    `SELECT vehicle_id, COALESCE(SUM(total_amount), 0)::float8 AS diesel
     FROM fuel_records WHERE fuel_date BETWEEN $1 AND $2 GROUP BY vehicle_id`,
    [startDate, endDate]
  );

  const fastagRes = await query<{ vehicle_id: number; fastag: number }>(
    `SELECT vehicle_id, COALESCE(SUM(amount), 0)::float8 AS fastag
     FROM fastag_transactions WHERE transaction_date BETWEEN $1 AND $2 GROUP BY vehicle_id`,
    [startDate, endDate]
  );

  const startMonth = startDate.slice(0, 7);
  const endMonth = endDate.slice(0, 7);
  const salaryRes = await query<{ vehicle_id: number; salary: number }>(
    `SELECT vehicle_id,
            COALESCE(SUM(fixed_salary + incentives - deductions), 0)::float8 AS salary
     FROM salary_records
     WHERE salary_month BETWEEN $1 AND $2 AND vehicle_id IS NOT NULL
     GROUP BY vehicle_id`,
    [startMonth, endMonth]
  );

  const maintRes = await query<{ vehicle_id: number; cost: number }>(
    `SELECT vehicle_id, COALESCE(SUM(repair_cost), 0)::float8 AS cost
     FROM maintenance_records WHERE service_date BETWEEN $1 AND $2 GROUP BY vehicle_id`,
    [startDate, endDate]
  );

  const expRes = await query<{
    vehicle_id: number;
    maintenance_exp: number;
    other_operating: number;
    emi_principal: number;
    depreciation: number;
    accounting_adj: number;
  }>(
    `SELECT vehicle_id,
            COALESCE(SUM(CASE WHEN category IN ('vehicle_maintenance','engine_repairs','tyre_replacement') THEN amount ELSE 0 END), 0)::float8 AS maintenance_exp,
            COALESCE(SUM(CASE WHEN is_operating = TRUE AND category NOT IN ('diesel','fastag','driver_salary','trip_allowance','vehicle_maintenance','engine_repairs','tyre_replacement') THEN amount ELSE 0 END), 0)::float8 AS other_operating,
            COALESCE(SUM(CASE WHEN category = 'emi_principal' THEN amount ELSE 0 END), 0)::float8 AS emi_principal,
            COALESCE(SUM(CASE WHEN category = 'depreciation' THEN amount ELSE 0 END), 0)::float8 AS depreciation,
            COALESCE(SUM(CASE WHEN category = 'accounting_adjustment' THEN amount ELSE 0 END), 0)::float8 AS accounting_adj
     FROM expenses
     WHERE expense_date BETWEEN $1 AND $2
     GROUP BY vehicle_id`,
    [startDate, endDate]
  );

  const byVehicle = vehiclesRes.rows.map((v) => {
    const rev = revenueRes.rows.find((r) => r.vehicle_id === v.id);
    const fuel = fuelRes.rows.find((r) => r.vehicle_id === v.id);
    const ft = fastagRes.rows.find((r) => r.vehicle_id === v.id);
    const sal = salaryRes.rows.find((r) => r.vehicle_id === v.id);
    const mnt = maintRes.rows.find((r) => r.vehicle_id === v.id);
    const ex = expRes.rows.find((r) => r.vehicle_id === v.id);

    const revenue = rev?.revenue || 0;
    const tripsCount = rev?.trips || 0;
    const tripAllowances = rev?.allowances || 0;
    const diesel = fuel?.diesel || 0;
    const fastag = ft?.fastag || 0;
    const driverSalary = sal?.salary || 0;
    // Avoid double-counting maintenance: use maintenance_records + non-duplicated expense maintenance max/sum
    const maintenance = (ex?.maintenance_exp || 0) + (mnt?.cost || 0);
    const otherOperating = ex?.other_operating || 0;

    const totalOperatingExpenses =
      diesel + fastag + driverSalary + tripAllowances + maintenance + otherOperating;
    const operatingProfit = revenue - totalOperatingExpenses;

    // Non-operating accounting adjustments kept strictly separate
    const emiPrincipal = ex?.emi_principal || 0;
    const depreciation = ex?.depreciation || 0;
    const accountingAdjustments = ex?.accounting_adj || 0;
    const totalAdjustments = emiPrincipal + depreciation + accountingAdjustments;
    const accountingNetProfit = operatingProfit - totalAdjustments;

    return {
      vehicleId: v.id,
      registrationNumber: v.registration_number,
      label: v.label,
      tripsCount,
      revenue: Number(revenue.toFixed(2)),
      diesel: Number(diesel.toFixed(2)),
      fastag: Number(fastag.toFixed(2)),
      driverSalary: Number(driverSalary.toFixed(2)),
      tripAllowances: Number(tripAllowances.toFixed(2)),
      maintenance: Number(maintenance.toFixed(2)),
      otherOperating: Number(otherOperating.toFixed(2)),
      totalOperatingExpenses: Number(totalOperatingExpenses.toFixed(2)),
      operatingProfit: Number(operatingProfit.toFixed(2)),
      emiPrincipal: Number(emiPrincipal.toFixed(2)),
      depreciation: Number(depreciation.toFixed(2)),
      accountingAdjustments: Number(accountingAdjustments.toFixed(2)),
      totalAdjustments: Number(totalAdjustments.toFixed(2)),
      accountingNetProfit: Number(accountingNetProfit.toFixed(2)),
    };
  });

  const combined = byVehicle.reduce(
    (acc, v) => ({
      tripsCount: acc.tripsCount + v.tripsCount,
      revenue: acc.revenue + v.revenue,
      diesel: acc.diesel + v.diesel,
      fastag: acc.fastag + v.fastag,
      driverSalary: acc.driverSalary + v.driverSalary,
      tripAllowances: acc.tripAllowances + v.tripAllowances,
      maintenance: acc.maintenance + v.maintenance,
      otherOperating: acc.otherOperating + v.otherOperating,
      totalOperatingExpenses: acc.totalOperatingExpenses + v.totalOperatingExpenses,
      operatingProfit: acc.operatingProfit + v.operatingProfit,
      emiPrincipal: acc.emiPrincipal + v.emiPrincipal,
      depreciation: acc.depreciation + v.depreciation,
      accountingAdjustments: acc.accountingAdjustments + v.accountingAdjustments,
      totalAdjustments: acc.totalAdjustments + v.totalAdjustments,
      accountingNetProfit: acc.accountingNetProfit + v.accountingNetProfit,
    }),
    {
      tripsCount: 0,
      revenue: 0,
      diesel: 0,
      fastag: 0,
      driverSalary: 0,
      tripAllowances: 0,
      maintenance: 0,
      otherOperating: 0,
      totalOperatingExpenses: 0,
      operatingProfit: 0,
      emiPrincipal: 0,
      depreciation: 0,
      accountingAdjustments: 0,
      totalAdjustments: 0,
      accountingNetProfit: 0,
    }
  );

  return { startDate, endDate, byVehicle, combined };
}

router.get(
  '/',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const range = resolveDateRange(req.query as Record<string, unknown>);
    const pnl = await calculatePnL(range.startDate, range.endDate);

    // Monthly trend for last 6 months
    const monthlyTrend = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
      const s = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-01`;
      const e = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
      const label = start.toLocaleString('en-IN', { month: 'short', year: '2-digit' });
      const data = await calculatePnL(s, e);
      monthlyTrend.push({
        month: label,
        monthKey: s.slice(0, 7),
        revenue: data.combined.revenue,
        expenses: data.combined.totalOperatingExpenses,
        diesel: data.combined.diesel,
        fastag: data.combined.fastag,
        operatingProfit: data.combined.operatingProfit,
        accountingNetProfit: data.combined.accountingNetProfit,
      });
    }

    res.json({ range, pnl, monthlyTrend });
  })
);

export default router;
