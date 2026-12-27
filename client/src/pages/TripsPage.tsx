import React, { useEffect, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, UploadCloud, Pencil, Trash2, Receipt, Eye } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, todayISO, TRIP_STATUS_COLORS } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import type { Driver, Trip, Vehicle } from '../types';
import {
  Badge,
  DemoTag,
  EmptyState,
  ErrorAlert,
  LoadingState,
  Modal,
  PageHeader,
} from '../components/ui';
import { ReceiptUploaderModal } from '../components/ReceiptUploaderModal';
import { ReceiptPreviewModal } from '../components/ReceiptPreviewModal';

const STATUS_LIST = [
  'planned',
  'loading',
  'loaded',
  'in_transit',
  'delivered',
  'payment_pending',
  'completed',
  'cancelled',
];

const emptyForm = (vehicleId?: number | null, driverId?: number | null) => ({
  tripDate: todayISO(),
  vehicleId: vehicleId ? String(vehicleId) : '',
  driverId: driverId ? String(driverId) : '',
  tripType: 'company_trip',
  customerName: '',
  companyName: '',
  customerContact: '',
  loadingLocation: '',
  unloadingLocation: '',
  material: '',
  quantity: '',
  quantityUnit: 'Tons',
  freightAmount: '',
  advanceAmount: '',
  tripAllowance: '',
  startOdometer: '',
  endOdometer: '',
  status: 'planned',
  notes: '',
});

export const TripsPage: React.FC = () => {
  const { user, isOwner } = useAuth();
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();

  const [trips, setTrips] = useState<Trip[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [vehicleFilter, setVehicleFilter] = useState('');

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTrip, setEditingTrip] = useState<Trip | null>(null);
  const [form, setForm] = useState(() => emptyForm(user?.vehicleId, user?.driverId));
  const [saving, setSaving] = useState(false);
  const [existingReceipts, setExistingReceipts] = useState<any[]>([]);

  // Receipt Uploader & Preview
  const [uploadTarget, setUploadTarget] = useState<{ id: number; code: string } | null>(null);
  const [previewRcp, setPreviewRcp] = useState<any>(null);

  const loadMeta = useCallback(async () => {
    try {
      const [vRes, dRes] = await Promise.all([
        apiRequest('/api/vehicles'),
        apiRequest('/api/vehicles/drivers'),
      ]);
      setVehicles(vRes.vehicles || []);
      setDrivers(dRes.drivers || []);
    } catch {
      // ignore
    }
  }, []);

  const loadTrips = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (vehicleFilter) qs.set('vehicleId', vehicleFilter);
      const res = await apiRequest(`/api/trips?${qs.toString()}`);
      setTrips(res.trips || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, vehicleFilter]);

  useEffect(() => {
    loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  useRealtimeRefresh(['trip:changed', 'receipt:changed', 'system:mode'], loadTrips);

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      openCreate();
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const openCreate = () => {
    setEditingTrip(null);
    setExistingReceipts([]);
    setForm(
      emptyForm(
        user?.vehicleId || vehicles[0]?.id || null,
        user?.driverId || drivers[0]?.id || null
      )
    );
    setModalOpen(true);
  };

  const openEdit = async (trip: Trip) => {
    setEditingTrip(trip);
    setForm({
      tripDate: String(trip.trip_date).slice(0, 10),
      vehicleId: String(trip.vehicle_id),
      driverId: String(trip.driver_id),
      tripType: trip.trip_type,
      customerName: trip.customer_name || '',
      companyName: trip.company_name || '',
      customerContact: trip.customer_contact || '',
      loadingLocation: trip.loading_location || '',
      unloadingLocation: trip.unloading_location || '',
      material: trip.material || '',
      quantity: String(trip.quantity ?? ''),
      quantityUnit: trip.quantity_unit || 'Tons',
      freightAmount: String(trip.freight_amount ?? ''),
      advanceAmount: String(trip.advance_amount ?? ''),
      tripAllowance: String(trip.trip_allowance ?? ''),
      startOdometer: trip.start_odometer != null ? String(trip.start_odometer) : '',
      endOdometer: trip.end_odometer != null ? String(trip.end_odometer) : '',
      status: trip.status,
      notes: trip.notes || '',
    });
    setModalOpen(true);
    try {
      const detail = await apiRequest(`/api/trips/${trip.id}`);
      setExistingReceipts(detail.receipts || []);
    } catch {
      setExistingReceipts([]);
    }
  };

  const refreshEditReceipts = async () => {
    if (!editingTrip) return;
    try {
      const detail = await apiRequest(`/api/trips/${editingTrip.id}`);
      setExistingReceipts(detail.receipts || []);
    } catch {
      // ignore
    }
  };

  const handleSave = async (openUploaderAfter = false) => {
    setSaving(true);
    setError(null);
    try {
      const payload = {
        tripDate: form.tripDate,
        vehicleId: form.vehicleId ? Number(form.vehicleId) : undefined,
        driverId: form.driverId ? Number(form.driverId) : undefined,
        tripType: form.tripType,
        customerName: form.customerName,
        companyName: form.companyName || null,
        customerContact: form.customerContact || null,
        loadingLocation: form.loadingLocation,
        unloadingLocation: form.unloadingLocation,
        material: form.material,
        quantity: Number(form.quantity || 0),
        quantityUnit: form.quantityUnit,
        freightAmount: Number(form.freightAmount || 0),
        advanceAmount: Number(form.advanceAmount || 0),
        tripAllowance: Number(form.tripAllowance || 0),
        startOdometer: form.startOdometer ? Number(form.startOdometer) : null,
        endOdometer: form.endOdometer ? Number(form.endOdometer) : null,
        status: form.status,
        notes: form.notes || null,
      };
      const res = editingTrip
        ? await apiRequest(`/api/trips/${editingTrip.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiRequest('/api/trips', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      const savedTrip = res.trip;
      await loadTrips();
      if (openUploaderAfter && savedTrip) {
        setModalOpen(false);
        setUploadTarget({ id: savedTrip.id, code: savedTrip.trip_code });
      } else {
        setModalOpen(false);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t('confirmDelete'))) return;
    try {
      await apiRequest(`/api/trips/${id}`, { method: 'DELETE' });
      loadTrips();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const remainingCalc = Math.max(
    0,
    Number(form.freightAmount || 0) - Number(form.advanceAmount || 0)
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navTrips')}
        subtitle="Unique Trip IDs, loading/unloading details, status tracking & receipt uploads."
        actions={
          <button type="button" onClick={openCreate} className="btn-primary">
            <Plus className="h-4 w-4" /> {t('newTrip')}
          </button>
        }
      />

      <ErrorAlert message={error} />

      {/* Search & Filters */}
      <div className="card p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            className="input pl-9"
            placeholder="Search Trip ID, customer, location, material, lorry..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {isOwner && (
          <select
            className="input sm:w-44"
            value={vehicleFilter}
            onChange={(e) => setVehicleFilter(e.target.value)}
          >
            <option value="">All Lorries</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.registration_number}
              </option>
            ))}
          </select>
        )}
        <select
          className="input sm:w-48"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="all">{t('all')} Statuses</option>
          {STATUS_LIST.map((st) => (
            <option key={st} value={st}>
              {t(`status_${st}` as TranslationKey)}
            </option>
          ))}
        </select>
      </div>

      {/* Trips Table / Mobile Cards */}
      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : trips.length === 0 ? (
          <EmptyState
            message={t('noData')}
            action={
              <button type="button" onClick={openCreate} className="btn-primary">
                + {t('newTrip')}
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left">{t('tripId')}</th>
                  <th className="px-4 py-3 text-left">{t('date')}</th>
                  <th className="px-4 py-3 text-left">{t('lorry')}</th>
                  <th className="px-4 py-3 text-left">Customer &amp; Load</th>
                  <th className="px-4 py-3 text-left">Route</th>
                  <th className="px-4 py-3 text-right">Freight / Bal</th>
                  <th className="px-4 py-3 text-left">{t('status')}</th>
                  <th className="px-4 py-3 text-right">{t('actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {trips.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-bold text-navy-900">
                          {tr.trip_code}
                        </span>
                        {tr.is_demo && <DemoTag />}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {tr.trip_type === 'own_load' ? t('ownLoad') : t('companyTrip')}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {formatDate(tr.trip_date)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="text-xs font-bold text-slate-900">{tr.vehicle_reg}</p>
                      <p className="text-[11px] text-slate-500">{tr.driver_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-xs font-semibold text-slate-900">{tr.customer_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {tr.material} • {tr.quantity} {tr.quantity_unit}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-800 whitespace-nowrap">
                      {tr.loading_location} → {tr.unloading_location}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <p className="text-xs font-bold text-slate-900">
                        {formatINR(tr.freight_amount)}
                      </p>
                      {Number(tr.remaining_payment) > 0 && (
                        <p className="text-[11px] font-semibold text-orange-600">
                          Due: {formatINR(tr.remaining_payment)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge className={TRIP_STATUS_COLORS[tr.status] || ''}>
                        {t(`status_${tr.status}` as TranslationKey)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setUploadTarget({ id: tr.id, code: tr.trip_code })}
                          className="inline-flex items-center gap-1 rounded-lg bg-orange-50 border border-orange-200 px-2.5 py-1.5 text-xs font-semibold text-brand-orange hover:bg-orange-100"
                          title={t('uploadReceipts')}
                        >
                          <UploadCloud className="h-3.5 w-3.5" />
                          <span>{tr.receipt_count || 0}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(tr)}
                          className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                          title={t('edit')}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={() => handleDelete(tr.id)}
                            className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100"
                            title={t('delete')}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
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

      {/* Create / Edit Trip Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingTrip ? `${t('editTrip')} — ${editingTrip.trip_code}` : t('newTrip')}
        size="lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave(false);
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">{t('tripDate')}</label>
              <input
                type="date"
                required
                className="input"
                value={form.tripDate}
                onChange={(e) => setForm({ ...form, tripDate: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('lorry')}</label>
              <select
                className="input"
                disabled={!isOwner}
                value={form.vehicleId}
                onChange={(e) => {
                  const vid = e.target.value;
                  const veh = vehicles.find((v) => String(v.id) === vid);
                  setForm({
                    ...form,
                    vehicleId: vid,
                    driverId: veh?.assigned_driver_id ? String(veh.assigned_driver_id) : form.driverId,
                  });
                }}
              >
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.registration_number} ({v.label})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">{t('driver')}</label>
              <select
                className="input"
                disabled={!isOwner}
                value={form.driverId}
                onChange={(e) => setForm({ ...form, driverId: e.target.value })}
              >
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">{t('tripType')}</label>
              <select
                className="input"
                value={form.tripType}
                onChange={(e) => setForm({ ...form, tripType: e.target.value })}
              >
                <option value="company_trip">{t('companyTrip')}</option>
                <option value="own_load">{t('ownLoad')}</option>
              </select>
            </div>
            <div>
              <label className="label">{t('customerName')}</label>
              <input
                type="text"
                required
                className="input"
                value={form.customerName}
                onChange={(e) => setForm({ ...form, customerName: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('companyName')}</label>
              <input
                type="text"
                className="input"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">{t('customerContact')}</label>
              <input
                type="text"
                className="input"
                value={form.customerContact}
                onChange={(e) => setForm({ ...form, customerContact: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('loadingLocation')}</label>
              <input
                type="text"
                required
                className="input"
                value={form.loadingLocation}
                onChange={(e) => setForm({ ...form, loadingLocation: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('unloadingLocation')}</label>
              <input
                type="text"
                required
                className="input"
                value={form.unloadingLocation}
                onChange={(e) => setForm({ ...form, unloadingLocation: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">{t('material')}</label>
              <input
                type="text"
                required
                className="input"
                placeholder="Cement, Granite, Steel..."
                value={form.material}
                onChange={(e) => setForm({ ...form, material: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">{t('quantity')}</label>
                <input
                  type="number"
                  step="0.01"
                  className="input"
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Unit</label>
                <select
                  className="input"
                  value={form.quantityUnit}
                  onChange={(e) => setForm({ ...form, quantityUnit: e.target.value })}
                >
                  <option value="Tons">Tons</option>
                  <option value="Bags">Bags</option>
                  <option value="Units">Units</option>
                  <option value="Load">Load</option>
                </select>
              </div>
            </div>
            <div>
              <label className="label">{t('status')}</label>
              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value })}
              >
                {STATUS_LIST.map((st) => (
                  <option key={st} value={st}>
                    {t(`status_${st}` as TranslationKey)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-50 rounded-xl p-3 border border-slate-200">
            <div>
              <label className="label">{t('freightAmount')}</label>
              <input
                type="number"
                step="0.01"
                className="input"
                value={form.freightAmount}
                onChange={(e) => setForm({ ...form, freightAmount: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('advanceAmount')}</label>
              <input
                type="number"
                step="0.01"
                className="input"
                value={form.advanceAmount}
                onChange={(e) => setForm({ ...form, advanceAmount: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('remainingPayment')}</label>
              <div className="input bg-slate-100 font-bold text-orange-700">
                {formatINR(remainingCalc)}
              </div>
            </div>
            <div>
              <label className="label">{t('tripAllowance')}</label>
              <input
                type="number"
                step="0.01"
                className="input"
                value={form.tripAllowance}
                onChange={(e) => setForm({ ...form, tripAllowance: e.target.value })}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label">{t('startOdometer')}</label>
              <input
                type="number"
                step="0.1"
                className="input"
                value={form.startOdometer}
                onChange={(e) => setForm({ ...form, startOdometer: e.target.value })}
              />
            </div>
            <div>
              <label className="label">{t('endOdometer')}</label>
              <input
                type="number"
                step="0.1"
                className="input"
                value={form.endOdometer}
                onChange={(e) => setForm({ ...form, endOdometer: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label className="label">{t('notes')}</label>
            <textarea
              rows={2}
              className="input"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          {/* Dedicated Upload Receipts Section inside Create & Edit Trip */}
          <div className="rounded-xl border border-orange-200 bg-orange-50/50 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-navy-900">
                <Receipt className="h-4 w-4 text-brand-orange" />
                <span>{t('uploadReceipts')} ({existingReceipts.length})</span>
              </div>
              {editingTrip ? (
                <button
                  type="button"
                  onClick={() => setUploadTarget({ id: editingTrip.id, code: editingTrip.trip_code })}
                  className="btn-primary py-1.5 text-xs"
                >
                  <UploadCloud className="h-4 w-4" /> {t('uploadReceipts')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="btn-blue py-1.5 text-xs"
                >
                  <UploadCloud className="h-4 w-4" /> {t('saveAndUploadReceipts')}
                </button>
              )}
            </div>

            {existingReceipts.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {existingReceipts.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between rounded-lg bg-white border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    <span className="truncate font-medium">
                      {r.original_filename} —{' '}
                      <span className="text-slate-500">
                        {t(`rcp_${r.category}` as TranslationKey)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewRcp(r)}
                      className="text-brand-blue font-semibold inline-flex items-center gap-1 ml-2 shrink-0"
                    >
                      <Eye className="h-3.5 w-3.5" /> {t('view')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" className="btn-secondary" onClick={() => setModalOpen(false)}>
              {t('cancel')}
            </button>
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? t('loading') : t('save')}
            </button>
          </div>
        </form>
      </Modal>

      <ReceiptUploaderModal
        open={Boolean(uploadTarget)}
        onClose={() => setUploadTarget(null)}
        tripId={uploadTarget?.id || null}
        tripCode={uploadTarget?.code}
        onUploaded={() => {
          loadTrips();
          refreshEditReceipts();
        }}
      />

      <ReceiptPreviewModal
        open={Boolean(previewRcp)}
        onClose={() => setPreviewRcp(null)}
        title={previewRcp?.original_filename || 'Receipt Preview'}
        fileUrl={previewRcp ? `/api/receipts/${previewRcp.id}/file` : null}
        downloadUrl={previewRcp ? `/api/receipts/${previewRcp.id}/file?download=1` : null}
        filename={previewRcp?.original_filename || ''}
        mimeType={previewRcp?.mime_type}
      />
    </div>
  );
};
