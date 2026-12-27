import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  Package,
  CheckCircle2,
  Clock,
  IndianRupee,
  TrendingDown,
  Fuel,
  CreditCard,
  Wallet,
  HandCoins,
  Wrench,
  TrendingUp,
  AlertTriangle,
  Receipt,
  Eye,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { apiRequest } from '../lib/api';
import { buildDateQuery, formatDate, formatINR, TRIP_STATUS_COLORS } from '../lib/format';
import { useI18n } from '../i18n';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import type { TranslationKey } from '../i18n/en';
import type { DateFilterValue } from '../types';
import { Badge, ErrorAlert, LoadingState, PageHeader, StatCard } from '../components/ui';
import { DateFilterBar } from '../components/DateFilterBar';
import { ReceiptPreviewModal } from '../components/ReceiptPreviewModal';

export const OwnerDashboard: React.FC = () => {
  const { t } = useI18n();
  const [dateFilter, setDateFilter] = useState<DateFilterValue>({ preset: 'this_month' });
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = buildDateQuery(dateFilter);
      const res = await apiRequest(`/api/dashboard/owner?${qs}`);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [dateFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeRefresh(['*'], load);

  const k = data?.kpis || {};
  const monthly = data?.charts?.monthly || [];
  const lorry = data?.charts?.lorryComparison || [];

  const kFmt = (val: number) => `₹${Math.round(val / 1000)}k`;

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('navDashboard')}
        subtitle={`${t('brandName')} • ${data?.range ? `${formatDate(data.range.startDate)} → ${formatDate(data.range.endDate)}` : ''}`}
        actions={
          <Link to="/trips" className="btn-primary">
            + {t('newTrip')}
          </Link>
        }
      />

      <DateFilterBar value={dateFilter} onChange={setDateFilter} showAllTime />
      <ErrorAlert message={error} />

      {loading && !data ? (
        <LoadingState message={t('loading')} />
      ) : (
        <>
          {/* 12 Owner KPI Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            <StatCard label={t('kpiTotalLorries')} value={k.totalLorries ?? 2} subtext="TS25T2139 • TS20T2889" icon={<Truck className="h-5 w-5" />} accent="navy" />
            <StatCard label={t('kpiMonthlyLoads')} value={k.totalMonthlyLoads ?? 0} icon={<Package className="h-5 w-5" />} accent="blue" />
            <StatCard label={t('kpiCompletedTrips')} value={k.completedTrips ?? 0} icon={<CheckCircle2 className="h-5 w-5" />} accent="emerald" />
            <StatCard label={t('kpiPendingTrips')} value={k.pendingTrips ?? 0} subtext={k.pendingPaymentAmount > 0 ? `Due: ${formatINR(k.pendingPaymentAmount)}` : undefined} icon={<Clock className="h-5 w-5" />} accent="amber" />

            <StatCard label={t('kpiTotalRevenue')} value={formatINR(k.totalRevenue)} icon={<IndianRupee className="h-5 w-5" />} accent="blue" />
            <StatCard label={t('kpiTotalExpenses')} value={formatINR(k.totalExpenses)} icon={<TrendingDown className="h-5 w-5" />} accent="red" />
            <StatCard label={t('kpiDieselExpenses')} value={formatINR(k.dieselExpenses)} icon={<Fuel className="h-5 w-5" />} accent="orange" />
            <StatCard label={t('kpiFastagExpenses')} value={formatINR(k.fastagExpenses)} icon={<CreditCard className="h-5 w-5" />} accent="indigo" />

            <StatCard label={t('kpiDriverSalaries')} value={formatINR(k.driverSalaries)} icon={<Wallet className="h-5 w-5" />} accent="cyan" />
            <StatCard label={t('kpiTripAllowances')} value={formatINR(k.tripAllowances)} icon={<HandCoins className="h-5 w-5" />} accent="amber" />
            <StatCard label={t('kpiMaintenanceExpenses')} value={formatINR(k.maintenanceExpenses)} icon={<Wrench className="h-5 w-5" />} accent="red" />
            <StatCard
              label={t('kpiNetOperatingProfit')}
              value={formatINR(k.netOperatingProfit)}
              subtext={`Non-op adj: ${formatINR(k.nonOperatingAdjustments)}`}
              icon={<TrendingUp className="h-5 w-5" />}
              accent={(k.netOperatingProfit ?? 0) >= 0 ? 'emerald' : 'red'}
            />
          </div>

          {/* 7 Interactive Graphs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. Monthly Income */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartMonthlyIncome')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Bar dataKey="income" name="Income" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 2. Monthly Expenses */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartMonthlyExpenses')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Bar dataKey="expenses" name="Expenses" fill="#EF4444" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 3. Lorry-wise Revenue Comparison */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartLorryRevenue')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={lorry}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Legend />
                    <Bar dataKey="revenue" name="Revenue" fill="#2563EB" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="profit" name="Operating Profit" fill="#10B981" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 4. Lorry-wise Expense Comparison */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartLorryExpense')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={lorry}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="name" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Legend />
                    <Bar dataKey="diesel" name="Diesel" fill="#F97316" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="fastag" name="FASTag" fill="#6366F1" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenses" name="Total Op. Exp." fill="#0F172A" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 5. FASTag Spending Chart */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartFastagSpending')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis tickFormatter={(v) => `₹${v}`} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Line type="monotone" dataKey="fastag" name="FASTag" stroke="#6366F1" strokeWidth={3} dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 6. Diesel Spending Chart */}
            <div className="card p-4">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartDieselSpending')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Area type="monotone" dataKey="diesel" name="Diesel" stroke="#F97316" fill="#FFEDD5" strokeWidth={2.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 7. Monthly Operating Profit (full width) */}
            <div className="card p-4 lg:col-span-2">
              <h3 className="text-sm font-bold text-slate-900 mb-3">{t('chartMonthlyProfit')}</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={monthly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" fontSize={12} />
                    <YAxis tickFormatter={kFmt} fontSize={11} />
                    <Tooltip formatter={(v: any) => formatINR(v)} />
                    <Legend />
                    <Area type="monotone" dataKey="profit" name="Operating Profit" stroke="#10B981" fill="#D1FAE5" strokeWidth={2.5} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Alerts + Recent Receipts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" /> {t('expiringAlerts')}
                </h3>
                <Link to="/documents" className="text-xs font-semibold text-brand-blue hover:underline">
                  View all
                </Link>
              </div>
              {data?.expiringDocs?.length ? (
                <div className="space-y-2">
                  {data.expiringDocs.map((doc: any) => (
                    <div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">{doc.document_name}</p>
                        <p className="text-slate-500">{doc.registration_number} • Due {formatDate(doc.expiry_date)}</p>
                      </div>
                      <Badge className={doc.days_left <= 0 ? 'bg-red-100 text-red-700 border-red-200' : doc.days_left <= 7 ? 'bg-orange-100 text-orange-700 border-orange-200' : 'bg-amber-100 text-amber-700 border-amber-200'}>
                        {doc.days_left <= 0 ? t('expired') : `${doc.days_left} ${t('days')}`}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-4">{t('noData')}</p>
              )}
            </div>

            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-brand-orange" /> Recent Uploaded Receipts
                </h3>
                <Link to="/receipts" className="text-xs font-semibold text-brand-blue hover:underline">
                  Open Gallery
                </Link>
              </div>
              {data?.recentReceipts?.length ? (
                <div className="space-y-2">
                  {data.recentReceipts.map((r: any) => (
                    <div key={r.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-800 truncate">{r.original_filename}</p>
                        <p className="text-slate-500">{r.trip_code} • {r.vehicle_reg} • {r.uploader_name}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewReceipt(r)}
                        className="btn-secondary py-1 px-2 text-xs shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5" /> {t('view')}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-4">{t('noData')}</p>
              )}
            </div>
          </div>

          {/* Recent Trips Table */}
          <div className="card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200">
              <h3 className="text-sm font-bold text-slate-900">Recent Trips</h3>
              <Link to="/trips" className="text-xs font-semibold text-brand-blue hover:underline">
                Manage All Trips
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5 text-left">{t('tripId')}</th>
                    <th className="px-4 py-2.5 text-left">{t('date')}</th>
                    <th className="px-4 py-2.5 text-left">{t('lorry')}</th>
                    <th className="px-4 py-2.5 text-left">Route</th>
                    <th className="px-4 py-2.5 text-right">Freight</th>
                    <th className="px-4 py-2.5 text-center">Receipts</th>
                    <th className="px-4 py-2.5 text-left">{t('status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.recentTrips || []).map((tr: any) => (
                    <tr key={tr.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono text-xs font-bold text-navy-900">{tr.trip_code}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{formatDate(tr.trip_date)}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold">{tr.vehicle_reg}</td>
                      <td className="px-4 py-2.5 text-xs">{tr.loading_location} → {tr.unloading_location}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold text-right">{formatINR(tr.freight_amount)}</td>
                      <td className="px-4 py-2.5 text-xs text-center">{tr.receipt_count || 0}</td>
                      <td className="px-4 py-2.5">
                        <Badge className={TRIP_STATUS_COLORS[tr.status] || ''}>
                          {t(`status_${tr.status}` as TranslationKey)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <ReceiptPreviewModal
        open={Boolean(previewReceipt)}
        onClose={() => setPreviewReceipt(null)}
        title={previewReceipt ? `${previewReceipt.trip_code} — ${t(`rcp_${previewReceipt.category}` as TranslationKey)}` : ''}
        fileUrl={previewReceipt ? `/api/receipts/${previewReceipt.id}/file` : null}
        downloadUrl={previewReceipt ? `/api/receipts/${previewReceipt.id}/file?download=1` : null}
        filename={previewReceipt?.original_filename || ''}
        mimeType={previewReceipt?.mime_type}
      />
    </div>
  );
};
