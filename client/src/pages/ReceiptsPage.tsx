import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Eye,
  Download,
  Trash2,
  FileText,
  Image as ImageIcon,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { formatDate, formatFileSize, RECEIPT_CATEGORIES } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';
import type { Trip, TripReceipt, Vehicle } from '../types';
import {
  Badge,
  DemoTag,
  EmptyState,
  ErrorAlert,
  LoadingState,
  Modal,
  PageHeader,
} from '../components/ui';
import { ReceiptPreviewModal } from '../components/ReceiptPreviewModal';
import { ReceiptUploaderModal } from '../components/ReceiptUploaderModal';

export const ReceiptsPage: React.FC = () => {
  const { isOwner } = useAuth();
  const { t } = useI18n();
  const [receipts, setReceipts] = useState<TripReceipt[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [vehicleId, setVehicleId] = useState('');
  const [preview, setPreview] = useState<TripReceipt | null>(null);

  const [pickTripModal, setPickTripModal] = useState(false);
  const [selectedTrip, setSelectedTrip] = useState<{ id: number; code: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (category !== 'all') qs.set('category', category);
      if (vehicleId) qs.set('vehicleId', vehicleId);
      const res = await apiRequest(`/api/receipts?${qs.toString()}`);
      setReceipts(res.receipts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, category, vehicleId]);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeRefresh(['receipt:changed', 'system:mode'], load);

  useEffect(() => {
    apiRequest('/api/vehicles').then((r) => setVehicles(r.vehicles || [])).catch(() => {});
    apiRequest('/api/trips').then((r) => setTrips(r.trips || [])).catch(() => {});
  }, []);

  const handleDelete = async (id: number) => {
    if (!window.confirm(t('confirmDelete'))) return;
    try {
      await apiRequest(`/api/receipts/${id}`, { method: 'DELETE' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navReceipts')}
        subtitle="All uploaded trip bills stored securely in private storage with strict role-based access."
        actions={
          <button type="button" onClick={() => setPickTripModal(true)} className="btn-primary">
            <UploadCloud className="h-4 w-4" /> {t('uploadReceipts')}
          </button>
        }
      />

      <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-800">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>
          {t('privateStorageBadge')}. Files are never exposed publicly and are checked against user
          role &amp; driver assignment on every request.
        </span>
      </div>

      <ErrorAlert message={error} />

      <div className="card p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            className="input pl-9"
            placeholder="Search filename, Trip ID, customer, lorry..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input sm:w-52" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">{t('all')} Categories</option>
          {RECEIPT_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(`rcp_${c}` as TranslationKey)}
            </option>
          ))}
        </select>
        {isOwner && (
          <select className="input sm:w-44" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
            <option value="">All Lorries</option>
            {vehicles.map((v) => (
              <option key={v.id} value={v.id}>
                {v.registration_number}
              </option>
            ))}
          </select>
        )}
      </div>

      {loading ? (
        <LoadingState message={t('loading')} />
      ) : receipts.length === 0 ? (
        <div className="card">
          <EmptyState message={t('noData')} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {receipts.map((r) => {
            const isImg = r.mime_type.startsWith('image/');
            return (
              <div key={r.id} className="card p-4 flex flex-col justify-between gap-3 hover:shadow-md transition-shadow">
                <div className="flex items-start gap-3">
                  <div
                    className={`h-11 w-11 rounded-xl flex items-center justify-center shrink-0 ${
                      isImg ? 'bg-blue-50 text-blue-600' : 'bg-red-50 text-red-600'
                    }`}
                  >
                    {isImg ? <ImageIcon className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="text-sm font-bold text-slate-900 truncate">{r.original_filename}</p>
                      {r.is_demo && <DemoTag />}
                    </div>
                    <p className="text-xs font-mono font-semibold text-brand-orange mt-0.5">
                      {r.trip_code} • {r.vehicle_reg}
                    </p>
                    <div className="mt-1.5">
                      <Badge className="bg-slate-100 text-slate-700 border-slate-200">
                        {t(`rcp_${r.category}` as TranslationKey)}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-500 space-y-0.5 border-t border-slate-100 pt-2.5">
                  <p>Uploaded by: <strong className="text-slate-700">{r.uploader_name}</strong></p>
                  <p>Date: {formatDate(r.uploaded_at)} • Size: {formatFileSize(r.file_size_bytes)}</p>
                  {r.notes && <p className="italic truncate">“{r.notes}”</p>}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreview(r)}
                    className="btn-secondary flex-1 py-1.5 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5" /> {t('view')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadAuthenticatedFile(`/api/receipts/${r.id}/file?download=1`, r.original_filename)
                    }
                    className="btn-blue flex-1 py-1.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> {t('download')}
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => handleDelete(r.id)}
                      className="btn-danger p-1.5"
                      title={t('delete')}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ReceiptPreviewModal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview ? `${preview.trip_code} — ${t(`rcp_${preview.category}` as TranslationKey)}` : ''}
        fileUrl={preview ? `/api/receipts/${preview.id}/file` : null}
        downloadUrl={preview ? `/api/receipts/${preview.id}/file?download=1` : null}
        filename={preview?.original_filename || ''}
        mimeType={preview?.mime_type}
      />

      <Modal open={pickTripModal} onClose={() => setPickTripModal(false)} title="Select Trip for Receipt Upload" size="sm">
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {trips.map((tr) => (
            <button
              key={tr.id}
              type="button"
              onClick={() => {
                setPickTripModal(false);
                setSelectedTrip({ id: tr.id, code: tr.trip_code });
              }}
              className="w-full text-left rounded-lg border border-slate-200 hover:border-brand-orange hover:bg-orange-50/40 p-3 text-xs transition-colors"
            >
              <p className="font-mono font-bold text-navy-900">{tr.trip_code} • {tr.vehicle_reg}</p>
              <p className="text-slate-600 mt-0.5">{tr.loading_location} → {tr.unloading_location} ({formatDate(tr.trip_date)})</p>
            </button>
          ))}
        </div>
      </Modal>

      <ReceiptUploaderModal
        open={Boolean(selectedTrip)}
        onClose={() => setSelectedTrip(null)}
        tripId={selectedTrip?.id || null}
        tripCode={selectedTrip?.code}
        onUploaded={load}
      />
    </div>
  );
};
