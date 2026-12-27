import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Plus, Upload, Trash2, CreditCard, Info } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { Trip, Vehicle } from '../types';
import {
  Badge,
  DemoTag,
  EmptyState,
  ErrorAlert,
  LoadingState,
  Modal,
  PageHeader,
  StatCard,
} from '../components/ui';

export const FastagPage: React.FC = () => {
  const { user, isOwner } = useAuth();
  const { t } = useI18n();
  const [txs, setTxs] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState({
    transactionDate: todayISO(),
    vehicleId: user?.vehicleId ? String(user.vehicleId) : '',
    tollPlazaName: '',
    route: '',
    amount: '',
    transactionId: '',
    tripId: '',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/api/fastag');
      setTxs(res.transactions || []);
      if (isOwner) {
        const s = await apiRequest('/api/fastag/summary?preset=financial_year');
        setSummary(s.summary);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    load();
    apiRequest('/api/vehicles').then((r) => {
      setVehicles(r.vehicles || []);
      if (!form.vehicleId && r.vehicles?.[0]) {
        setForm((f) => ({ ...f, vehicleId: String(r.vehicles[0].id) }));
      }
    }).catch(() => {});
    apiRequest('/api/trips').then((r) => setTrips(r.trips || [])).catch(() => {});
  }, [load]);

  useRealtimeRefresh(['fastag:changed', 'system:mode'], load);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/fastag', {
        method: 'POST',
        body: JSON.stringify({
          transactionDate: form.transactionDate,
          vehicleId: form.vehicleId ? Number(form.vehicleId) : undefined,
          tollPlazaName: form.tollPlazaName,
          route: form.route || null,
          amount: Number(form.amount),
          transactionId: form.transactionId || null,
          tripId: form.tripId ? Number(form.tripId) : null,
          notes: form.notes || null,
        }),
      });
      setModalOpen(false);
      setForm({ ...form, tollPlazaName: '', route: '', amount: '', transactionId: '', tripId: '', notes: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleImportFile = async (file?: File) => {
    if (!file) return;
    setError(null);
    setImportMsg(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest('/api/fastag/import', { method: 'POST', body: fd });
      setImportMsg(`Imported ${res.imported} of ${res.totalRows} rows (${res.matched} matched to trips, ${res.skipped} skipped).`);
      load();
    } catch (err: any) {
      setError(err.message);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t('confirmDelete'))) return;
    await apiRequest(`/api/fastag/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navFastag')}
        subtitle={t('manualNote')}
        actions={
          <>
            {isOwner && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.xlsx"
                  className="hidden"
                  onChange={(e) => handleImportFile(e.target.files?.[0])}
                />
                <button type="button" onClick={() => fileRef.current?.click()} className="btn-blue">
                  <Upload className="h-4 w-4" /> {t('importStatement')}
                </button>
              </>
            )}
            <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
              <Plus className="h-4 w-4" /> {t('addFastag')}
            </button>
          </>
        }
      />

      <div className="flex items-center gap-2 rounded-xl bg-indigo-50 border border-indigo-200 px-4 py-2.5 text-xs text-indigo-800">
        <Info className="h-4 w-4 shrink-0" />
        <span>
          CSV/Excel import columns: <code>date</code>, <code>lorry number</code> (TS25T2139 / TS20T2889),{' '}
          <code>toll plaza</code>, <code>amount</code>, <code>transaction id</code>, <code>route</code>.
        </span>
      </div>

      {importMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          {importMsg}
        </div>
      )}
      <ErrorAlert message={error} />

      {isOwner && summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Total FASTag (FY)" value={formatINR(summary.total)} icon={<CreditCard className="h-5 w-5" />} accent="indigo" />
          <StatCard label="TS25T2139 (Lorry 1)" value={formatINR(summary.lorry1)} icon={<CreditCard className="h-5 w-5" />} accent="orange" />
          <StatCard label="TS20T2889 (Lorry 2)" value={formatINR(summary.lorry2)} icon={<CreditCard className="h-5 w-5" />} accent="blue" />
          <StatCard
            label="Monthly / Yearly"
            value={formatINR(summary.monthlySpending)}
            subtext={`Today: ${formatINR(summary.dailySpending)} • Yr: ${formatINR(summary.yearlySpending)}`}
            icon={<CreditCard className="h-5 w-5" />}
            accent="navy"
          />
        </div>
      )}

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : txs.length === 0 ? (
          <EmptyState message={t('noData')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">{t('date')}</th>
                  <th className="px-4 py-3 text-left">{t('lorry')}</th>
                  <th className="px-4 py-3 text-left">{t('tollPlaza')}</th>
                  <th className="px-4 py-3 text-left">{t('transactionId')}</th>
                  <th className="px-4 py-3 text-left">{t('tripId')}</th>
                  <th className="px-4 py-3 text-right">{t('amount')}</th>
                  <th className="px-4 py-3 text-left">{t('reconciliation')}</th>
                  {isOwner && <th className="px-4 py-3 text-right">{t('actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(tx.transaction_date)}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{tx.vehicle_reg}</td>
                    <td className="px-4 py-2.5">
                      <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        {tx.toll_plaza_name} {tx.is_demo && <DemoTag />}
                      </p>
                      <p className="text-[11px] text-slate-500">{tx.route || '-'}</p>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-600">{tx.transaction_id || '-'}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-brand-blue">{tx.trip_code || '-'}</td>
                    <td className="px-4 py-2.5 text-right text-xs font-bold text-slate-900">{formatINR(tx.amount)}</td>
                    <td className="px-4 py-2.5">
                      <Badge
                        className={
                          tx.reconciliation_status === 'matched'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : tx.reconciliation_status === 'discrepancy'
                            ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }
                      >
                        {tx.reconciliation_status}
                      </Badge>
                    </td>
                    {isOwner && (
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => handleDelete(tx.id)} className="btn-danger p-1.5">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('addFastag')} size="md">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('date')}</label>
              <input type="date" required className="input" value={form.transactionDate} onChange={(e) => setForm({ ...form, transactionDate: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('lorry')}</label>
              <select className="input" disabled={!isOwner} value={form.vehicleId} onChange={(e) => setForm({ ...form, vehicleId: e.target.value })}>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>{v.registration_number}</option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('tollPlaza')}</label>
              <input type="text" required className="input" value={form.tollPlazaName} onChange={(e) => setForm({ ...form, tollPlazaName: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('route')}</label>
              <input type="text" className="input" value={form.route} onChange={(e) => setForm({ ...form, route: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('amount')} (₹)</label>
              <input type="number" step="0.01" required className="input" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('transactionId')}</label>
              <input type="text" className="input" value={form.transactionId} onChange={(e) => setForm({ ...form, transactionId: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Link to {t('tripId')} (optional)</label>
            <select className="input" value={form.tripId} onChange={(e) => setForm({ ...form, tripId: e.target.value })}>
              <option value="">— None —</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.trip_code} ({tr.vehicle_reg} • {tr.loading_location} → {tr.unloading_location})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
