import { Router } from 'express';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { query } from '../db/index.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { asyncHandler, HttpError } from '../middleware/errorHandler.js';
import { toCsv } from '../utils/csvExcel.js';
import { resolveDateRange } from '../utils/dateFilter.js';
import { calculatePnL } from './pnl.js';
import { logAudit } from '../utils/audit.js';

const router = Router();

interface ReportData {
  title: string;
  headers: string[];
  rows: (string | number)[][];
}

async function buildReport(type: string, startDate: string, endDate: string, vehicleId?: number): Promise<ReportData> {
  const vFilter = vehicleId ? `AND vehicle_id = ${Number(vehicleId)}` : '';

  switch (type) {
    case 'daily_trips':
    case 'weekly_trips':
    case 'monthly_trips':
    case 'annual_trips':
    case 'lorry_wise':
    case 'driver_wise': {
      const r = await query(
        `SELECT t.trip_code, t.trip_date::text, v.registration_number, d.full_name, t.trip_type,
                t.customer_name, t.loading_location, t.unloading_location, t.material,
                t.quantity::float8, t.quantity_unit, t.freight_amount::float8,
                t.advance_amount::float8, t.remaining_payment::float8, t.trip_allowance::float8,
                t.distance_km::float8, t.status
         FROM trips t
         JOIN vehicles v ON v.id = t.vehicle_id
         JOIN drivers d ON d.id = t.driver_id
         WHERE t.trip_date BETWEEN $1 AND $2 ${vehicleId ? `AND t.vehicle_id = ${Number(vehicleId)}` : ''}
         ORDER BY ${type === 'lorry_wise' ? 'v.registration_number ASC, ' : type === 'driver_wise' ? 'd.full_name ASC, ' : ''}t.trip_date DESC`,
        [startDate, endDate]
      );
      return {
        title: `${type.replace(/_/g, ' ').toUpperCase()} REPORT (${startDate} to ${endDate})`,
        headers: ['Trip ID', 'Date', 'Lorry', 'Driver', 'Type', 'Customer', 'From', 'To', 'Material', 'Qty', 'Freight (Rs)', 'Advance (Rs)', 'Balance (Rs)', 'Allowance (Rs)', 'KM', 'Status'],
        rows: r.rows.map((x) => [
          x.trip_code, x.trip_date, x.registration_number, x.full_name, x.trip_type,
          x.customer_name, x.loading_location, x.unloading_location, x.material,
          `${x.quantity} ${x.quantity_unit}`, x.freight_amount, x.advance_amount,
          x.remaining_payment, x.trip_allowance, x.distance_km ?? '', x.status,
        ]),
      };
    }
    case 'diesel': {
      const r = await query(
        `SELECT f.fuel_date::text, v.registration_number, COALESCE(d.full_name,'-') AS driver_name,
                f.fuel_station, f.litres::float8, f.price_per_litre::float8, f.total_amount::float8,
                f.km_travelled::float8, f.mileage_kmpl::float8, f.cost_per_km::float8
         FROM fuel_records f
         JOIN vehicles v ON v.id = f.vehicle_id
         LEFT JOIN drivers d ON d.id = f.driver_id
         WHERE f.fuel_date BETWEEN $1 AND $2 ${vFilter.replace('vehicle_id', 'f.vehicle_id')}
         ORDER BY f.fuel_date DESC`,
        [startDate, endDate]
      );
      return {
        title: `DIESEL & FUEL REPORT (${startDate} to ${endDate})`,
        headers: ['Date', 'Lorry', 'Driver', 'Fuel Station', 'Litres', 'Rate (Rs)', 'Total (Rs)', 'KM', 'Mileage (km/L)', 'Cost/KM (Rs)'],
        rows: r.rows.map((x) => [
          x.fuel_date, x.registration_number, x.driver_name, x.fuel_station,
          x.litres, x.price_per_litre, x.total_amount, x.km_travelled ?? '',
          x.mileage_kmpl ?? '', x.cost_per_km ?? '',
        ]),
      };
    }
    case 'fastag': {
      const r = await query(
        `SELECT f.transaction_date::text, v.registration_number, COALESCE(d.full_name,'-') AS driver_name,
                f.toll_plaza_name, COALESCE(f.route,'-') AS route, f.amount::float8,
                COALESCE(f.transaction_id,'-') AS tx_id, COALESCE(t.trip_code,'-') AS trip_code,
                f.reconciliation_status
         FROM fastag_transactions f
         JOIN vehicles v ON v.id = f.vehicle_id
         LEFT JOIN drivers d ON d.id = f.driver_id
         LEFT JOIN trips t ON t.id = f.trip_id
         WHERE f.transaction_date BETWEEN $1 AND $2 ${vFilter.replace('vehicle_id', 'f.vehicle_id')}
         ORDER BY f.transaction_date DESC`,
        [startDate, endDate]
      );
      return {
        title: `FASTAG & TOLL REPORT (${startDate} to ${endDate})`,
        headers: ['Date', 'Lorry', 'Driver', 'Toll Plaza', 'Route', 'Amount (Rs)', 'Transaction ID', 'Trip ID', 'Reconciliation'],
        rows: r.rows.map((x) => [
          x.transaction_date, x.registration_number, x.driver_name, x.toll_plaza_name,
          x.route, x.amount, x.tx_id, x.trip_code, x.reconciliation_status,
        ]),
      };
    }
    case 'salary': {
      const r = await query(
        `SELECT s.salary_month, d.full_name, COALESCE(v.registration_number,'-') AS reg,
                s.fixed_salary::float8, s.trip_allowances::float8, s.incentives::float8,
                s.deductions::float8, s.total_salary::float8, s.advance_payments::float8,
                s.amount_paid::float8, s.outstanding_balance::float8, s.status
         FROM salary_records s
         JOIN drivers d ON d.id = s.driver_id
         LEFT JOIN vehicles v ON v.id = s.vehicle_id
         WHERE s.salary_month BETWEEN $1 AND $2
         ORDER BY s.salary_month DESC, d.full_name ASC`,
        [startDate.slice(0, 7), endDate.slice(0, 7)]
      );
      return {
        title: `DRIVER SALARY REPORT (${startDate.slice(0, 7)} to ${endDate.slice(0, 7)})`,
        headers: ['Month', 'Driver', 'Lorry', 'Fixed (Rs)', 'Allowances (Rs)', 'Incentives (Rs)', 'Deductions (Rs)', 'Total Salary (Rs)', 'Advances (Rs)', 'Paid (Rs)', 'Balance (Rs)', 'Status'],
        rows: r.rows.map((x) => [
          x.salary_month, x.full_name, x.reg, x.fixed_salary, x.trip_allowances,
          x.incentives, x.deductions, x.total_salary, x.advance_payments,
          x.amount_paid, x.outstanding_balance, x.status,
        ]),
      };
    }
    case 'customer_payments': {
      const r = await query(
        `SELECT c.customer_name, COALESCE(c.company_name,'-') AS company,
                COALESCE(c.contact_number,'-') AS phone,
                COALESCE((SELECT SUM(t.freight_amount)::float8 FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'),0) AS business,
                COALESCE((SELECT SUM(t.advance_amount)::float8 FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'),0) AS received,
                COALESCE((SELECT SUM(t.remaining_payment)::float8 FROM trips t WHERE t.customer_id = c.id AND t.status <> 'cancelled'),0) AS pending
         FROM customers c
         ORDER BY pending DESC, c.customer_name ASC`
      );
      return {
        title: `CUSTOMER PAYMENT REPORT`,
        headers: ['Customer', 'Company', 'Phone', 'Total Business (Rs)', 'Payments Received (Rs)', 'Outstanding (Rs)'],
        rows: r.rows.map((x) => [x.customer_name, x.company, x.phone, x.business, x.received, x.pending]),
      };
    }
    case 'maintenance': {
      const r = await query(
        `SELECT m.service_date::text, v.registration_number, m.odometer_reading::float8,
                m.work_performed, COALESCE(m.garage_name,'-') AS garage,
                m.repair_cost::float8, COALESCE(m.next_service_date::text,'-') AS next_date
         FROM maintenance_records m
         JOIN vehicles v ON v.id = m.vehicle_id
         WHERE m.service_date BETWEEN $1 AND $2 ${vFilter.replace('vehicle_id', 'm.vehicle_id')}
         ORDER BY m.service_date DESC`,
        [startDate, endDate]
      );
      return {
        title: `MAINTENANCE REPORT (${startDate} to ${endDate})`,
        headers: ['Date', 'Lorry', 'Odometer', 'Work Performed', 'Garage', 'Cost (Rs)', 'Next Service'],
        rows: r.rows.map((x) => [
          x.service_date, x.registration_number, x.odometer_reading ?? '', x.work_performed,
          x.garage, x.repair_cost, x.next_date,
        ]),
      };
    }
    case 'pnl': {
      const pnl = await calculatePnL(startDate, endDate);
      const headers = ['Lorry', 'Trips', 'Revenue (Rs)', 'Diesel (Rs)', 'FASTag (Rs)', 'Salaries (Rs)', 'Allowances (Rs)', 'Maintenance (Rs)', 'Other Op. (Rs)', 'Operating Profit (Rs)', 'EMI Principal (Rs)', 'Depreciation (Rs)', 'Accounting Profit (Rs)'];
      const rows: (string | number)[][] = pnl.byVehicle.map((v) => [
        `${v.label} (${v.registrationNumber})`, v.tripsCount, v.revenue, v.diesel, v.fastag,
        v.driverSalary, v.tripAllowances, v.maintenance, v.otherOperating,
        v.operatingProfit, v.emiPrincipal, v.depreciation, v.accountingNetProfit,
      ]);
      const c = pnl.combined;
      rows.push([
        'COMBINED FLEET', c.tripsCount, c.revenue, c.diesel, c.fastag,
        c.driverSalary, c.tripAllowances, c.maintenance, c.otherOperating,
        c.operatingProfit, c.emiPrincipal, c.depreciation, c.accountingNetProfit,
      ]);
      return { title: `PROFIT & LOSS REPORT (${startDate} to ${endDate})`, headers, rows };
    }
    default:
      throw new HttpError(400, `Unsupported report type: ${type}`);
  }
}

router.get(
  '/:type',
  requireAuth,
  requireOwner,
  asyncHandler(async (req, res) => {
    const type = String(req.params.type);
    const format = String(req.query.format || 'json').toLowerCase();
    const range = resolveDateRange(req.query as Record<string, unknown>);
    const vehicleId = req.query.vehicleId ? Number(req.query.vehicleId) : undefined;
    const report = await buildReport(type, range.startDate, range.endDate, vehicleId);

    if (format === 'json') {
      res.json({ range, report });
      return;
    }

    await logAudit({
      req,
      action: 'EXPORT_REPORT',
      entityType: 'report',
      summary: `Exported ${type} report as ${format.toUpperCase()} (${range.startDate} to ${range.endDate})`,
    });

    const filename = `BRLT_${type}_${range.startDate}_to_${range.endDate}`;

    if (format === 'csv') {
      const csv = toCsv(report.headers, report.rows);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
      res.send('\uFEFF' + csv);
      return;
    }

    if (format === 'xlsx') {
      const wb = new ExcelJS.Workbook();
      wb.creator = 'Bethu Ramesh Lorry Transport';
      const ws = wb.addWorksheet(type.slice(0, 28));
      ws.addRow(['Bethu Ramesh Lorry Transport — ' + report.title]);
      ws.addRow([]);
      const headerRow = ws.addRow(report.headers);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } };
      for (const row of report.rows) {
        ws.addRow(row);
      }
      ws.columns.forEach((col) => {
        col.width = 18;
      });
      const buf = await wb.xlsx.writeBuffer();
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.xlsx"`);
      res.send(Buffer.from(buf));
      return;
    }

    if (format === 'pdf') {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
      doc.pipe(res);

      doc.rect(0, 0, doc.page.width, 52).fill('#0F172A');
      doc.fillColor('#F97316').fontSize(14).font('Helvetica-Bold').text('BETHU RAMESH LORRY TRANSPORT', 28, 12);
      doc.fillColor('#E2E8F0').fontSize(10).font('Helvetica').text(report.title, 28, 30);

      const startX = 28;
      const tableWidth = doc.page.width - 56;
      const colCount = report.headers.length;
      const colW = tableWidth / colCount;
      let y = 66;

      doc.rect(startX, y, tableWidth, 20).fill('#1E293B');
      doc.fillColor('#FFFFFF').fontSize(7).font('Helvetica-Bold');
      report.headers.forEach((h, i) => {
        doc.text(String(h), startX + i * colW + 2, y + 6, { width: colW - 4, ellipsis: true });
      });
      y += 22;

      doc.font('Helvetica').fontSize(6.8);
      report.rows.forEach((row, rIdx) => {
        if (y > doc.page.height - 42) {
          doc.addPage({ size: 'A4', layout: 'landscape', margin: 28 });
          y = 32;
        }
        if (rIdx % 2 === 1) {
          doc.rect(startX, y - 2, tableWidth, 16).fill('#F8FAFC');
        }
        doc.fillColor('#0F172A');
        row.forEach((cell, i) => {
          doc.text(String(cell ?? ''), startX + i * colW + 2, y + 2, { width: colW - 4, ellipsis: true });
        });
        y += 16;
      });

      doc.end();
      return;
    }

    throw new HttpError(400, `Unsupported format: ${format}. Use json, csv, xlsx, or pdf.`);
  })
);

export default router;
