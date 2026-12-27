import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Truck,
  PlusCircle,
  UploadCloud,
  Fuel,
  CreditCard,
  Banknote,
  Wallet,
  ShieldCheck,
  MapPinned,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, formatNumber, TRIP_STATUS_COLORS } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import { Badge, ErrorAlert, LoadingState } from '../components/ui';

export const DriverDashboard: React.FC = () => {
  const { user } = useAuth();
  const { t } = useI18n();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    apiRequest('/api/dashboard/driver')
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  useRealtimeRefresh(['trip:changed', 'receipt:changed', 'salary:changed', 'notification:changed'], load);

  if (loading) return <LoadingState message={t('loading')} />;

  const v = data?.vehicle;
  const stats = data?.stats || {};
  const sal = data?.latestSalary;

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Driver Welcome & Assigned Lorry Card */}
      <div className="rounded-2xl bg-gradient-to-br from-navy-900 to-slate-800 text-white p-5 sm:p-6 shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-orange-400">
              {t('assignedLorry')}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold mt-1">
              {v?.registration_number || user?.vehicleReg}
            </h1>
            <p className="text-sm text-slate-300 mt-1">
              {v?.label} • {v?.make_model || ''} • {t('welcomeBack')}, {user?.fullName}
            </p>
          </div>
          <div className="h-14 w-14 rounded-2xl bg-brand-orange/20 border border-brand-orange/40 flex items-center justify-center shrink-0">
            <Truck className="h-8 w-8 text-brand-orange" />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-white/10 text-center">
          <div>
            <p className="text-[11px] text-slate-400">Odometer</p>
            <p className="text-base sm:text-lg font-bold">{formatNumber(v?.current_odometer)} km</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Completed</p>
            <p className="text-base sm:text-lg font-bold text-emerald-400">{stats.completed_trips || 0}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-400">Receipts</p>
            <p className="text-base sm:text-lg font-bold text-orange-300">{stats.receiptsUploaded || 0}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 rounded-xl bg-blue-50 border border-blue-200 px-4 py-2.5 text-xs text-blue-800">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>{t('driverPrivacyNotice')}</span>
      </div>

      <ErrorAlert message={error} />

      {/* Mobile-First Large Quick Action Buttons */}
      <div>
        <h2 className="text-sm font-bold text-slate-900 mb-3">{t('quickActions')}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <Link to="/trips?new=1" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-brand-orange hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-orange-50 text-brand-orange flex items-center justify-center">
              <PlusCircle className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('addNewTripBtn')}</span>
          </Link>

          <Link to="/trips" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-blue-500 hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-blue-50 text-brand-blue flex items-center justify-center">
              <UploadCloud className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('uploadReceiptBtn')}</span>
          </Link>

          <Link to="/fuel" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-amber-500 hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <Fuel className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('submitDieselBtn')}</span>
          </Link>

          <Link to="/fastag" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-indigo-500 hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <CreditCard className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('submitFastagBtn')}</span>
          </Link>

          <Link to="/expenses" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-red-400 hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center">
              <Banknote className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('submitExpenseBtn')}</span>
          </Link>

          <Link to="/salaries" className="card p-4 flex flex-col items-center text-center gap-2 hover:border-emerald-500 hover:shadow-md transition-all active:scale-95">
            <div className="h-12 w-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Wallet className="h-6 w-6" />
            </div>
            <span className="text-sm font-bold text-slate-900">{t('viewMySalaryBtn')}</span>
          </Link>
        </div>
      </div>

      {/* Personal Salary Snapshot */}
      {sal && (
        <div className="card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900">{t('navMySalary')} ({sal.salary_month})</h2>
            <Link to="/salaries" className="text-xs font-semibold text-brand-blue hover:underline">
              {t('view')}
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">{t('totalSalary')}</p>
              <p className="font-bold text-slate-900 mt-0.5">{formatINR(sal.total_salary)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 p-3">
              <p className="text-xs text-slate-500">{t('advancePayments')}</p>
              <p className="font-bold text-slate-900 mt-0.5">{formatINR(sal.advance_payments)}</p>
            </div>
            <div className="rounded-lg bg-emerald-50 p-3">
              <p className="text-xs text-emerald-700">{t('amountPaid')}</p>
              <p className="font-bold text-emerald-800 mt-0.5">{formatINR(sal.amount_paid)}</p>
            </div>
            <div className="rounded-lg bg-orange-50 p-3">
              <p className="text-xs text-orange-700">{t('outstandingBalance')}</p>
              <p className="font-bold text-orange-800 mt-0.5">{formatINR(sal.outstanding_balance)}</p>
            </div>
          </div>
        </div>
      )}

      {/* Driver's Recent Trips */}
      <div className="card p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <MapPinned className="h-4 w-4 text-brand-orange" /> My Recent Trips
          </h2>
          <Link to="/trips" className="text-xs font-semibold text-brand-blue hover:underline">
            All Trips
          </Link>
        </div>
        <div className="space-y-2.5">
          {(data?.recentTrips || []).map((tr: any) => (
            <div key={tr.id} className="rounded-xl border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-xs font-bold text-navy-900">{tr.trip_code}</span>
                  <Badge className={TRIP_STATUS_COLORS[tr.status] || ''}>
                    {t(`status_${tr.status}` as TranslationKey)}
                  </Badge>
                  <span className="text-xs text-slate-500">{formatDate(tr.trip_date)}</span>
                </div>
                <p className="text-sm font-semibold text-slate-900 mt-1">
                  {tr.loading_location} → {tr.unloading_location}
                </p>
                <p className="text-xs text-slate-500">
                  {tr.material} • {tr.quantity} {tr.quantity_unit} • Allowance: {formatINR(tr.trip_allowance)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> {tr.receipt_count || 0} receipts
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
