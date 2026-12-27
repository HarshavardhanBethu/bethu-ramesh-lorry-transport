import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { EXPENSE_CATEGORIES, formatDate, formatINR, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { Trip, Vehicle } from '../types';
import { Badge, DemoTag, EmptyState, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';

export const ExpensesPage: React.FC = () => {
  const { user, isOwner } = useAuth();
  const { t } = useI18n();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catFilter, setCatFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);

  const visibleCats = isOwner
    ? EXPENSE_CATEGORIES
    : EXPENSE_CATEGORIES.filter((c) => !['driver_salary', 'emi', 'emi_principal', 'depreciation', 'accounting_adjustment'].includes(c.key));

  const [form, setForm] = useState({
    expenseDate: todayISO(),
    vehicleId: user?.vehicleId ? String(user.vehicleId) : '',
    category: 'vehicle_maintenance',
    amount: '',
    paymentMethod: 'cash',
    description: '',
    tripId: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = catFilter !== 'all' ? `?category=${catFilter}` : '';
      const res = await apiRequest(`/api/expenses${qs}`);
      setExpenses(res.expenses || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [catFilter]);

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

  useRealtimeRefresh(['expense:changed', 'system:mode'], load);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          expenseDate: form.expenseDate,
          vehicleId: form.vehicleId ? Number(form.vehicleId) : undefined,
          category: form.category,
          amount: Number(form.amount),
          paymentMethod: form.paymentMethod,
          description: form.description || null,
          tripId: form.tripId ? Number(form.tripId) : null,
        }),
      });
      setModalOpen(false);
      setForm({ ...form, amount: '', description: '', tripId: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t('confirmDelete'))) return;
    await apiRequest(`/api/expenses/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navExpenses')}
        subtitle="Track maintenance, tyres, permits, insurance, challans & separate non-operating accounting adjustments."
        actions={
          <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> {t('addExpense')}
          </button>
        }
      />

      <ErrorAlert message={error} />

      <div className="card p-3 flex flex-wrap items-center gap-3">
        <select className="input sm:w-60" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
          <option value="all">{t('all')} Categories</option>
          {visibleCats.map((c) => (
            <option key={c.key} value={c.key}>{c.label}</option>
          ))}
        </select>
        <div className="ml-auto text-xs font-semibold text-slate-600">
          Total shown: <strong className="text-navy-900">{formatINR(expenses.reduce((s, x) => s + Number(x.amount), 0))}</strong>
        </div>
      </div>

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : expenses.length === 0 ? (
          <EmptyState message={t('noData')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">{t('date')}</th>
                  <th className="px-4 py-3 text-left">{t('lorry')}</th>
                  <th className="px-4 py-3 text-left">{t('category')}</th>
                  <th className="px-4 py-3 text-left">{t('description')}</th>
                  <th className="px-4 py-3 text-left">Method</th>
                  <th className="px-4 py-3 text-left">Type</th>
                  <th className="px-4 py-3 text-right">{t('amount')}</th>
                  {isOwner && <th className="px-4 py-3 text-right">{t('actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(ex.expense_date)}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{ex.vehicle_reg}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold text-slate-800 capitalize">
                      {ex.category.replace(/_/g, ' ')} {ex.is_demo && <DemoTag />}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{ex.description || '-'}</td>
                    <td className="px-4 py-2.5 text-xs uppercase text-slate-500">{ex.payment_method.replace(/_/g, ' ')}</td>
                    <td className="px-4 py-2.5">
                      <Badge className={ex.is_operating ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-purple-50 text-purple-700 border-purple-200'}>
                        {ex.is_operating ? t('operatingTag') : t('nonOperatingTag')}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs font-bold">{formatINR(ex.amount)}</td>
                    {isOwner && (
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => handleDelete(ex.id)} className="btn-danger p-1.5">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('addExpense')} size="md">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('date')}</label>
              <input type="date" required className="input" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} />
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
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('category')}</label>
              <select className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                {visibleCats.map((c) => (
                  <option key={c.key} value={c.key}>{c.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">{t('amount')} (₹)</label>
              <input type="number" step="0.01" required className="input" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('paymentMethod')}</label>
              <select className="input" value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="fastag_wallet">FASTag Wallet</option>
                <option value="fuel_card">Fuel Card</option>
                <option value="cheque">Cheque</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="label">Trip ID (optional)</label>
              <select className="input" value={form.tripId} onChange={(e) => setForm({ ...form, tripId: e.target.value })}>
                <option value="">— None —</option>
                {trips.map((tr) => (
                  <option key={tr.id} value={tr.id}>{tr.trip_code}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">{t('description')}</label>
            <textarea rows={2} className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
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
