import React, { useEffect, useState, useCallback } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { apiRequest } from '../lib/api';
import { buildDateQuery, formatDate, formatINR } from '../lib/format';
import { useI18n } from '../i18n';
import type { DateFilterValue } from '../types';
import { ErrorAlert, LoadingState, PageHeader } from '../components/ui';
import { DateFilterBar } from '../components/DateFilterBar';

export const PnLPage: React.FC = () => {
  const { t } = useI18n();
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month' });
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest(`/api/pnl?${buildDateQuery(dateFilter)}`);
      setData(res);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const vehicles = data?.pnl?.byVehicle || [];
  const combined = data?.pnl?.combined;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('navPnL')}
        subtitle="Operating Profit = Revenue − Diesel − FASTag − Salaries − Allowances − Maintenance − Other Operating Expenses. EMI Principal & Depreciation are kept strictly separate."
      />

      <DateFilterBar value={dateFilter} onChange={setDateFilter} showAllTime />
      <ErrorAlert message={error} />

      {loading && !data ? (
        <LoadingState message={t('loading')} />
      ) : (
        <>
          <div className="card overflow-hidden">
            <div className="px-4 py-3 bg-navy-900 text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">{t('operatingProfitTitle')}</h3>
              <span className="text-xs text-slate-300">
                {formatDate(data?.range?.startDate)} → {formatDate(data?.range?.endDate)}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Metric</th>
                    {vehicles.map((v: any) => (
                      <th key={v.vehicleId} className="px-4 py-3 text-right">
                        {v.label} ({v.registrationNumber})
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right bg-slate-100">{t('combinedFleet')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {[
                    ['Total Trips', (x: any) => x.tripsCount, ''],
                    ['Total Revenue (+)', (x: any) => formatINR(x.revenue), 'font-bold text-blue-700'],
                    ['Diesel Expenses (−)', (x: any) => formatINR(x.diesel), 'text-slate-700'],
                    ['FASTag Expenses (−)', (x: any) => formatINR(x.fastag), 'text-slate-700'],
                    ['Driver Salaries (−)', (x: any) => formatINR(x.driverSalary), 'text-slate-700'],
                    ['Trip Allowances (−)', (x: any) => formatINR(x.tripAllowances), 'text-slate-700'],
                    ['Maintenance & Repairs (−)', (x: any) => formatINR(x.maintenance), 'text-slate-700'],
                    ['Other Operating Expenses (−)', (x: any) => formatINR(x.otherOperating), 'text-slate-700'],
                    ['Total Operating Expenses', (x: any) => formatINR(x.totalOperatingExpenses), 'font-bold text-red-700'],
                    ['Net Operating Profit', (x: any) => formatINR(x.operatingProfit), 'font-extrabold text-sm text-emerald-700 bg-emerald-50/70'],
                  ].map(([label, getter, cls]: any) => (
                    <tr key={label}>
                      <td className={`px-4 py-2.5 font-semibold text-slate-800 ${cls.includes('bg-') ? 'bg-emerald-50/70' : ''}`}>{label}</td>
                      {vehicles.map((v: any) => (
                        <td key={v.vehicleId} className={`px-4 py-2.5 text-right ${cls}`}>{getter(v)}</td>
                      ))}
                      <td className={`px-4 py-2.5 text-right bg-slate-50 ${cls}`}>{combined ? getter(combined) : '-'}</td>
                    </tr>
                  ))}

                  <tr className="bg-purple-50/70 border-t-2 border-purple-200">
                    <td colSpan={vehicles.length + 2} className="px-4 py-2 text-xs font-bold uppercase text-purple-900">
                      {t('accountingAdjustmentsTitle')}
                    </td>
                  </tr>
                  {[
                    [t('emiPrincipal') + ' (−)', (x: any) => formatINR(x.emiPrincipal), 'text-purple-800'],
                    [t('depreciation') + ' (−)', (x: any) => formatINR(x.depreciation), 'text-purple-800'],
                    ['Other Accounting Adj. (−)', (x: any) => formatINR(x.accountingAdjustments), 'text-purple-800'],
                    [t('accountingNetProfit'), (x: any) => formatINR(x.accountingNetProfit), 'font-extrabold text-sm text-navy-900 bg-slate-100'],
                  ].map(([label, getter, cls]: any) => (
                    <tr key={label}>
                      <td className="px-4 py-2.5 font-semibold text-slate-700">{label}</td>
                      {vehicles.map((v: any) => (
                        <td key={v.vehicleId} className={`px-4 py-2.5 text-right ${cls}`}>{getter(v)}</td>
                      ))}
                      <td className={`px-4 py-2.5 text-right bg-slate-50 ${cls}`}>{combined ? getter(combined) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">6-Month Profit Comparison (Operating vs Accounting)</h3>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.monthlyTrend || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} fontSize={11} />
                  <Tooltip formatter={(v: any) => formatINR(v)} />
                  <Legend />
                  <Bar dataKey="revenue" name="Revenue" fill="#2563EB" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="operatingProfit" name="Operating Profit" fill="#10B981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="accountingNetProfit" name="Accounting Profit" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
