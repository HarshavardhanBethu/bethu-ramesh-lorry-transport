import React, { useEffect, useState, useCallback } from 'react';
import { Plus, RefreshCw, Banknote, History } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { currentMonthISO, formatDate, formatINR, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { Driver } from '../types';
import { Badge, DemoTag, EmptyState, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';

export const SalariesPage: React.FC = () => {
  const { isOwner } = useAuth();
  const { t } = useI18n();
  const [salaries, setSalaries] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [monthFilter, setMonthFilter] = useState('');

  const [salModal, setSalModal] = useState(false);
  const [payModal, setPayModal] = useState<any>(null);
  const [historyModal, setHistoryModal] = useState<any>(null);

  const [form, setForm] = useState({
    driverId: '',
    salaryMonth: currentMonthISO(),
    fixedSalary: '22000',
    tripAllowances: '0',
    incentives: '0',
    deductions: '0',
    notes: '',
  });
  const [payForm, setPayForm] = useState({
    paymentDate: todayISO(),
    paymentType: 'salary',
    amount: '',
    paymentMethod: 'upi',
    referenceNumber: '',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = monthFilter ? `?month=${monthFilter}` : '';
      const res = await apiRequest(`/api/salaries${qs}`);
      setSalaries(res.salaries || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [monthFilter]);

  useEffect(() => {
    load();
    if (isOwner) {
      apiRequest('/api/vehicles/drivers').then((r) => {
        setDrivers(r.drivers || []);
        if (r.drivers?.[0]) {
          setForm((f) => ({
            ...f,
            driverId: String(r.drivers[0].id),
            fixedSalary: String(r.drivers[0].default_monthly_salary || 22000),
          }));
        }
      }).catch(() => {});
    }
  }, [load, isOwner]);

  useRealtimeRefresh(['salary:changed', 'trip:changed', 'system:mode'], load);

  const calcTotal =
    Number(form.fixedSalary || 0) +
    Number(form.tripAllowances || 0) +
    Number(form.incentives || 0) -
    Number(form.deductions || 0);

  const handleSaveSalary = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/salaries', {
        method: 'POST',
        body: JSON.stringify({
          driverId: Number(form.driverId),
          salaryMonth: form.salaryMonth,
          fixedSalary: Number(form.fixedSalary),
          tripAllowances: Number(form.tripAllowances),
          incentives: Number(form.incentives),
          deductions: Number(form.deductions),
          notes: form.notes || null,
        }),
      });
      setSalModal(false);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    setError(null);
    try {
      await apiRequest('/api/salaries/payments', {
        method: 'POST',
        body: JSON.stringify({
          salaryRecordId: payModal.id,
          paymentDate: payForm.paymentDate,
          paymentType: payForm.paymentType,
          amount: Number(payForm.amount),
          paymentMethod: payForm.paymentMethod,
          referenceNumber: payForm.referenceNumber || null,
          notes: payForm.notes || null,
        }),
      });
      setPayModal(null);
      setPayForm({ ...payForm, amount: '', referenceNumber: '', notes: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleSyncAllowances = async () => {
    const month = monthFilter || currentMonthISO();
    try {
      await apiRequest('/api/salaries/sync-allowances', {
        method: 'POST',
        body: JSON.stringify({ salaryMonth: month }),
      });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={isOwner ? t('navSalaries') : t('navMySalary')}
        subtitle="Total Salary = Fixed + Trip Allowances + Incentives − Deductions. Balance = Total − Advances − Paid."
        actions={
          isOwner && (
            <>
              <button type="button" onClick={handleSyncAllowances} className="btn-blue">
                <RefreshCw className="h-4 w-4" /> {t('syncAllowances')}
              </button>
              <button type="button" onClick={() => setSalModal(true)} className="btn-primary">
                <Plus className="h-4 w-4" /> {t('setSalary')}
              </button>
            </>
          )
        }
      />

      <ErrorAlert message={error} />

      <div className="card p-3 flex items-center gap-3">
        <label className="text-xs font-semibold text-slate-600 uppercase">Filter Month:</label>
        <input
          type="month"
          className="input w-44 py-1.5 text-xs"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
        />
        {monthFilter && (
          <button type="button" className="text-xs text-brand-blue font-semibold" onClick={() => setMonthFilter('')}>
            Clear
          </button>
        )}
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : salaries.length === 0 ? (
          <EmptyState message={t('noData')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">Month</th>
                  <th className="px-4 py-3 text-left">{t('driver')}</th>
                  <th className="px-4 py-3 text-right">{t('fixedSalary')}</th>
                  <th className="px-4 py-3 text-right">{t('tripAllowances')}</th>
                  <th className="px-4 py-3 text-right">Inc. / Ded.</th>
                  <th className="px-4 py-3 text-right">{t('totalSalary')}</th>
                  <th className="px-4 py-3 text-right">Adv. / Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-left">{t('status')}</th>
                  <th className="px-4 py-3 text-right">{t('actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {salaries.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-xs font-bold">{s.salary_month}</td>
                    <td className="px-4 py-2.5">
                      <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        {s.driver_name} {s.is_demo && <DemoTag />}
                      </p>
                      <p className="text-[11px] text-slate-500">{s.vehicle_reg || '-'}</p>
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs">{formatINR(s.fixed_salary)}</td>
                    <td className="px-4 py-2.5 text-right text-xs">{formatINR(s.trip_allowances)}</td>
                    <td className="px-4 py-2.5 text-right text-xs">
                      <span className="text-emerald-700">+{formatINR(s.incentives)}</span>
                      <span className="text-slate-400"> / </span>
                      <span className="text-red-600">-{formatINR(s.deductions)}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-bold text-slate-900">{formatINR(s.total_salary)}</td>
                    <td className="px-4 py-2.5 text-right text-xs">
                      {formatINR(s.advance_payments)} / {formatINR(s.amount_paid)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-bold text-orange-700">{formatINR(s.outstanding_balance)}</td>
                    <td className="px-4 py-2.5">
                      <Badge className={s.status === 'paid' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : s.status === 'partial' ? 'bg-amber-50 text-amber-700 border-amber-200' : 'bg-red-50 text-red-700 border-red-200'}>
                        {s.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button type="button" onClick={() => setHistoryModal(s)} className="btn-secondary py-1 px-2 text-xs">
                          <History className="h-3.5 w-3.5" /> ({s.payments?.length || 0})
                        </button>
                        {isOwner && (
                          <button type="button" onClick={() => setPayModal(s)} className="btn-primary py-1 px-2.5 text-xs">
                            <Banknote className="h-3.5 w-3.5" /> Pay
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Set/Edit Salary Modal */}
      <Modal open={salModal} onClose={() => setSalModal(false)} title={t('setSalary')} size="md">
        <form onSubmit={handleSaveSalary} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('driver')}</label>
              <select
                className="input"
                value={form.driverId}
                onChange={(e) => {
                  const dr = drivers.find((x) => String(x.id) === e.target.value);
                  setForm({ ...form, driverId: e.target.value, fixedSalary: String(dr?.default_monthly_salary || 0) });
                }}
              >
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>{d.full_name} ({d.vehicle_reg || '-'})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Salary Month</label>
              <input type="month" required className="input" value={form.salaryMonth} onChange={(e) => setForm({ ...form, salaryMonth: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('fixedSalary')}</label>
              <input type="number" step="0.01" required className="input" value={form.fixedSalary} onChange={(e) => setForm({ ...form, fixedSalary: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('tripAllowances')}</label>
              <input type="number" step="0.01" className="input" value={form.tripAllowances} onChange={(e) => setForm({ ...form, tripAllowances: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('incentives')}</label>
              <input type="number" step="0.01" className="input" value={form.incentives} onChange={(e) => setForm({ ...form, incentives: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('deductions')}</label>
              <input type="number" step="0.01" className="input" value={form.deductions} onChange={(e) => setForm({ ...form, deductions: e.target.value })} />
            </div>
          </div>
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-sm font-bold text-emerald-800">
            Calculated {t('totalSalary')}: {formatINR(Math.max(0, calcTotal))}
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" className="btn-secondary" onClick={() => setSalModal(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Record Payment Modal */}
      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`${t('recordPayment')} — ${payModal?.driver_name || ''}`} size="sm">
        <form onSubmit={handleRecordPayment} className="space-y-3">
          <p className="text-xs text-slate-600">
            Month: <strong>{payModal?.salary_month}</strong> • Pending Balance: <strong className="text-orange-700">{formatINR(payModal?.outstanding_balance)}</strong>
          </p>
          <div>
            <label className="label">{t('date')}</label>
            <input type="date" required className="input" value={payForm.paymentDate} onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Payment Type</label>
              <select className="input" value={payForm.paymentType} onChange={(e) => setPayForm({ ...payForm, paymentType: e.target.value })}>
                <option value="salary">Salary</option>
                <option value="advance">Advance</option>
                <option value="allowance">Allowance</option>
                <option value="incentive">Incentive</option>
              </select>
            </div>
            <div>
              <label className="label">{t('amount')} (₹)</label>
              <input type="number" step="0.01" required className="input" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Method</label>
              <select className="input" value={payForm.paymentMethod} onChange={(e) => setPayForm({ ...payForm, paymentMethod: e.target.value })}>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="label">Ref #</label>
              <input type="text" className="input" value={payForm.referenceNumber} onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setPayModal(null)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Payment History Modal */}
      <Modal open={Boolean(historyModal)} onClose={() => setHistoryModal(null)} title={`${t('paymentHistory')} — ${historyModal?.driver_name} (${historyModal?.salary_month})`} size="md">
        {historyModal?.payments?.length ? (
          <div className="space-y-2">
            {historyModal.payments.map((p: any) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-bold text-slate-900 uppercase">{p.payment_type} • {p.payment_method}</p>
                  <p className="text-slate-500">{formatDate(p.payment_date)} {p.reference_number ? `• Ref: ${p.reference_number}` : ''}</p>
                </div>
                <p className="text-sm font-bold text-emerald-700">{formatINR(p.amount)}</p>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState message="No payments recorded yet." />
        )}
      </Modal>
    </div>
  );
};
