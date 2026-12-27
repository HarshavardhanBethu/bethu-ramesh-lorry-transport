import React, { useState } from 'react';
import { FileSpreadsheet, FileText, FileDown } from 'lucide-react';
import { downloadAuthenticatedFile } from '../lib/api';
import { buildDateQuery } from '../lib/format';
import { useI18n } from '../i18n';
import type { DateFilterValue } from '../types';
import { ErrorAlert, PageHeader } from '../components/ui';
import { DateFilterBar } from '../components/DateFilterBar';

const REPORTS = [
  { key: 'daily_trips', title: 'Daily Trip Report', desc: 'Day-by-day trip register with freight, advances & status.' },
  { key: 'weekly_trips', title: 'Weekly Trip Report', desc: 'Weekly loads, routes, materials & customer billing.' },
  { key: 'monthly_trips', title: 'Monthly Trip Report', desc: 'Complete monthly trips & loads summary.' },
  { key: 'annual_trips', title: 'Annual Trip Report', desc: 'Full financial year trip register.' },
  { key: 'lorry_wise', title: 'Lorry-wise Report', desc: 'Grouped trips for TS25T2139 and TS20T2889.' },
  { key: 'driver_wise', title: 'Driver-wise Report', desc: 'Trips and allowances grouped per driver.' },
  { key: 'diesel', title: 'Diesel & Fuel Report', desc: 'Litres, price/L, total cost, mileage & cost per km.' },
  { key: 'fastag', title: 'FASTag & Toll Report', desc: 'Toll plazas, transaction IDs & trip reconciliation.' },
  { key: 'salary', title: 'Driver Salary Report', desc: 'Fixed salary, allowances, incentives, advances & balance.' },
  { key: 'customer_payments', title: 'Customer Payment Report', desc: 'Total business, payments received & outstanding balances.' },
  { key: 'maintenance', title: 'Maintenance Report', desc: 'Service history, garages, repair costs & next service dates.' },
  { key: 'pnl', title: 'Profit & Loss Report', desc: 'Operating profit vs non-operating EMI/depreciation adjustments.' },
];

export const ReportsPage: React.FC = () => {
  const { t } = useI18n();
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month' });
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (key: string, format: 'xlsx' | 'pdf' | 'csv') => {
    setDownloading(`${key}_${format}`);
    setError(null);
    try {
      const qs = buildDateQuery(dateFilter);
      await downloadAuthenticatedFile(`/api/reports/${key}?format=${format}&${qs}`, `BRLT_${key}.${format}`);
    } catch (err: any) {
      setError(err.message || 'Export failed');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navReports')}
        subtitle="Download all 12 fleet, fuel, FASTag, salary, customer, maintenance & P&L reports in Excel (.xlsx), PDF, or CSV."
      />

      <DateFilterBar value={dateFilter} onChange={setDateFilter} showAllTime />
      <ErrorAlert message={error} />

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {REPORTS.map((r) => (
          <div key={r.key} className="card p-4 flex flex-col justify-between gap-4 hover:shadow-md transition-shadow">
            <div>
              <h3 className="text-sm font-bold text-slate-900">{r.title}</h3>
              <p className="text-xs text-slate-500 mt-1">{r.desc}</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                disabled={downloading === `${r.key}_xlsx`}
                onClick={() => download(r.key, 'xlsx')}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" /> XLSX
              </button>
              <button
                type="button"
                disabled={downloading === `${r.key}_pdf`}
                onClick={() => download(r.key, 'pdf')}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-red-50 border border-red-200 px-2 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              <button
                type="button"
                disabled={downloading === `${r.key}_csv`}
                onClick={() => download(r.key, 'csv')}
                className="inline-flex items-center justify-center gap-1 rounded-lg bg-blue-50 border border-blue-200 px-2 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
              >
                <FileDown className="h-3.5 w-3.5" /> CSV
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
