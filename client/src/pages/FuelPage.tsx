import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Fuel, Gauge, IndianRupee, Trash2 } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, formatNumber, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { Trip, Vehicle } from '../types';
import { DemoTag, EmptyState, ErrorAlert, LoadingState, Modal, PageHeader, StatCard } from '../components/ui';

export const FuelPage: React.FC = () => {
  const { user, isOwner } = useAuth();
  const { t } = useI18n();
  const [records, setRecords] = useState<any[]>([]);
  const [summaryData, setSummaryData] = useState<any>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState({
    fuelDate: todayISO(),
    vehicleId: user?.vehicleId ? String(user.vehicleId) : '',
    fuelStation: '',
    litres: '',
    pricePerLitre: '97.50',
    odometerReading: '',
    previousOdometer: '',
    tripId: '',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest('/api/fuel');
      setRecords(res.records || []);
      if (isOwner) {
        const s = await apiRequest('/api/fuel/summary?preset=all_time');
        setSummaryData(s);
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

  useRealtimeRefresh(['fuel:changed', 'system:mode'], load);

  const calcTotal = Number(form.litres || 0) * Number(form.pricePerLitre || 0);
  const calcKm =
    form.odometerReading && form.previousOdometer && Number(form.odometerReading) > Number(form.previousOdometer)
      ? Number(form.odometerReading) - Number(form.previousOdometer)
      : null;
  const calcMileage = calcKm && Number(form.litres) > 0 ? calcKm / Number(form.litres) : null;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/fuel', {
        method: 'POST',
        body: JSON.stringify({
          fuelDate: form.fuelDate,
          vehicleId: form.vehicleId ? Number(form.vehicleId) : undefined,
          fuelStation: form.fuelStation,
          litres: Number(form.litres),
          pricePerLitre: Number(form.pricePerLitre),
          odometerReading: form.odometerReading ? Number(form.odometerReading) : null,
          previousOdometer: form.previousOdometer ? Number(form.previousOdometer) : null,
          tripId: form.tripId ? Number(form.tripId) : null,
          notes: form.notes || null,
        }),
      });
      setModalOpen(false);
      setForm({ ...form, fuelStation: '', litres: '', odometerReading: '', previousOdometer: '', tripId: '', notes: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t('confirmDelete'))) return;
    await apiRequest(`/api/fuel/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navFuel')}
        subtitle="Automatic total cost (Litres × Price/L), mileage (KM ÷ Litres), and cost per km tracking."
        actions={
          <button type="button" onClick={() => setModalOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> {t('addDiesel')}
          </button>
        }
      />

      <ErrorAlert message={error} />

      {isOwner && summaryData && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label={t('totalConsumption')} value={`${formatNumber(summaryData.summary?.total_litres, 1)} L`} icon={<Fuel className="h-5 w-5" />} accent="orange" />
            <StatCard label={t('totalDieselCost')} value={formatINR(summaryData.summary?.total_cost)} icon={<IndianRupee className="h-5 w-5" />} accent="red" />
            <StatCard label={t('avgMileage')} value={`${formatNumber(summaryData.summary?.avg_mileage, 2)} km/L`} icon={<Gauge className="h-5 w-5" />} accent="emerald" />
            <StatCard label={t('costPerKm')} value={formatINR(summaryData.summary?.cost_per_km)} icon={<IndianRupee className="h-5 w-5" />} accent="blue" />
          </div>

          <div className="card p-4">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Lorry-wise Diesel Spending</h3>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={summaryData.byVehicle || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="registration_number" fontSize={12} />
                  <YAxis tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} fontSize={11} />
                  <Tooltip formatter={(v: any) => formatINR(v)} />
                  <Bar dataKey="total_cost" name="Diesel Cost" fill="#F97316" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : records.length === 0 ? (
          <EmptyState message={t('noData')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">{t('date')}</th>
                  <th className="px-4 py-3 text-left">{t('lorry')}</th>
                  <th className="px-4 py-3 text-left">{t('fuelStation')}</th>
                  <th className="px-4 py-3 text-right">{t('litres')}</th>
                  <th className="px-4 py-3 text-right">Rate</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Mileage</th>
                  <th className="px-4 py-3 text-right">Cost/KM</th>
                  {isOwner && <th className="px-4 py-3 text-right">{t('actions')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(rec.fuel_date)}</td>
                    <td className="px-4 py-2.5 text-xs font-semibold">{rec.vehicle_reg}</td>
                    <td className="px-4 py-2.5 text-xs">
                      <span className="font-medium text-slate-900">{rec.fuel_station}</span>{' '}
                      {rec.is_demo && <DemoTag />}
                      {rec.trip_code && <p className="font-mono text-[11px] text-brand-blue">{rec.trip_code}</p>}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs">{formatNumber(rec.litres, 2)} L</td>
                    <td className="px-4 py-2.5 text-right text-xs">{formatINR(rec.price_per_litre)}</td>
                    <td className="px-4 py-2.5 text-right text-xs font-bold">{formatINR(rec.total_amount)}</td>
                    <td className="px-4 py-2.5 text-right text-xs font-semibold text-emerald-700">
                      {rec.mileage_kmpl ? `${formatNumber(rec.mileage_kmpl, 2)} km/L` : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs">
                      {rec.cost_per_km ? formatINR(rec.cost_per_km) : '-'}
                    </td>
                    {isOwner && (
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" onClick={() => handleDelete(rec.id)} className="btn-danger p-1.5">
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

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={t('addDiesel')} size="md">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('date')}</label>
              <input type="date" required className="input" value={form.fuelDate} onChange={(e) => setForm({ ...form, fuelDate: e.target.value })} />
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
          <div>
            <label className="label">{t('fuelStation')}</label>
            <input type="text" required className="input" value={form.fuelStation} onChange={(e) => setForm({ ...form, fuelStation: e.target.value })} />
          </div>
          <div className="grid grid-cols-3 gap-3 bg-orange-50/50 border border-orange-200 rounded-xl p-3">
            <div>
              <label className="label">{t('litres')}</label>
              <input type="number" step="0.01" required className="input" value={form.litres} onChange={(e) => setForm({ ...form, litres: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('pricePerLitre')}</label>
              <input type="number" step="0.01" required className="input" value={form.pricePerLitre} onChange={(e) => setForm({ ...form, pricePerLitre: e.target.value })} />
            </div>
            <div>
              <label className="label">Total (Auto)</label>
              <div className="input bg-white font-bold text-brand-orange">{formatINR(calcTotal)}</div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Prev. Odometer (optional)</label>
              <input type="number" step="0.1" className="input" value={form.previousOdometer} onChange={(e) => setForm({ ...form, previousOdometer: e.target.value })} />
            </div>
            <div>
              <label className="label">Current Odometer</label>
              <input type="number" step="0.1" className="input" value={form.odometerReading} onChange={(e) => setForm({ ...form, odometerReading: e.target.value })} />
            </div>
          </div>
          {calcMileage && (
            <p className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              Estimated Mileage: {calcMileage.toFixed(2)} km/L ({calcKm?.toFixed(1)} km)
            </p>
          )}
          <div>
            <label className="label">Link to {t('tripId')} (optional)</label>
            <select className="input" value={form.tripId} onChange={(e) => setForm({ ...form, tripId: e.target.value })}>
              <option value="">— None —</option>
              {trips.map((tr) => (
                <option key={tr.id} value={tr.id}>{tr.trip_code} ({tr.vehicle_reg})</option>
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
