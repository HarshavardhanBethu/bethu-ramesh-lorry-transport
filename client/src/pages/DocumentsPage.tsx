import React, { useEffect, useState, useCallback } from 'react';
import { Plus, FileCheck2, Wrench, Eye, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDate, formatINR, todayISO } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import type { Vehicle } from '../types';
import { Badge, DemoTag, EmptyState, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';
import { ReceiptPreviewModal } from '../components/ReceiptPreviewModal';

export const DocumentsPage: React.FC = () => {
  const { isOwner } = useAuth();
  const { t } = useI18n();
  const [tab, setTab] = useState<'docs' | 'maintenance'>('docs');
  const [docs, setDocs] = useState<any[]>([]);
  const [maints, setMaints] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [docModal, setDocModal] = useState(false);
  const [mntModal, setMntModal] = useState(false);
  const [preview, setPreview] = useState<{ url: string; name: string; mime?: string } | null>(null);

  const [docForm, setDocForm] = useState({
    vehicleId: '',
    docType: 'insurance',
    documentName: '',
    documentNumber: '',
    issueDate: '',
    expiryDate: '',
    notes: '',
  });
  const [docFile, setDocFile] = useState<File | null>(null);

  const [mntForm, setMntForm] = useState({
    vehicleId: '',
    serviceDate: todayISO(),
    odometerReading: '',
    workPerformed: '',
    garageName: '',
    garageContact: '',
    repairCost: '',
    nextServiceDate: '',
    notes: '',
  });
  const [mntFile, setMntFile] = useState<File | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dRes, mRes] = await Promise.all([
        apiRequest('/api/documents'),
        apiRequest('/api/documents/maintenance'),
      ]);
      setDocs(dRes.documents || []);
      setMaints(mRes.records || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    apiRequest('/api/vehicles').then((r) => {
      setVehicles(r.vehicles || []);
      if (r.vehicles?.[0]) {
        const id = String(r.vehicles[0].id);
        setDocForm((f) => ({ ...f, vehicleId: f.vehicleId || id }));
        setMntForm((f) => ({ ...f, vehicleId: f.vehicleId || id }));
      }
    }).catch(() => {});
  }, [load]);

  const handleAddDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(docForm).forEach(([k, v]) => { if (v) fd.append(k, v); });
      if (docFile) fd.append('file', docFile);
      await apiRequest('/api/documents', { method: 'POST', body: fd });
      setDocModal(false);
      setDocFile(null);
      setDocForm({ ...docForm, documentName: '', documentNumber: '', issueDate: '', expiryDate: '', notes: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleAddMnt = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const fd = new FormData();
      Object.entries(mntForm).forEach(([k, v]) => { if (v) fd.append(k, v); });
      if (mntFile) fd.append('file', mntFile);
      await apiRequest('/api/documents/maintenance', { method: 'POST', body: fd });
      setMntModal(false);
      setMntFile(null);
      setMntForm({ ...mntForm, odometerReading: '', workPerformed: '', garageName: '', garageContact: '', repairCost: '', nextServiceDate: '', notes: '' });
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const expiryBadge = (daysLeft: number | null) => {
    if (daysLeft === null) return <Badge>No Expiry</Badge>;
    if (daysLeft <= 0) return <Badge className="bg-red-100 text-red-700 border-red-200">{t('expired')} ({Math.abs(daysLeft)}d)</Badge>;
    if (daysLeft <= 7) return <Badge className="bg-red-50 text-red-700 border-red-200">{daysLeft}d left</Badge>;
    if (daysLeft <= 15) return <Badge className="bg-orange-50 text-orange-700 border-orange-200">{daysLeft}d left</Badge>;
    if (daysLeft <= 30) return <Badge className="bg-amber-50 text-amber-700 border-amber-200">{daysLeft}d left</Badge>;
    return <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200">Valid ({daysLeft}d)</Badge>;
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navDocuments')}
        subtitle="RC, Insurance, FC, PUC, Permits & Road Tax with 30 / 15 / 7 / 0-day expiry reminders + Maintenance Register."
        actions={
          isOwner && (
            <button type="button" onClick={() => (tab === 'docs' ? setDocModal(true) : setMntModal(true))} className="btn-primary">
              <Plus className="h-4 w-4" /> {tab === 'docs' ? t('addDocument') : t('addMaintenance')}
            </button>
          )
        }
      />

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('docs')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === 'docs' ? 'bg-navy-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
        >
          <FileCheck2 className="h-4 w-4" /> {t('vehicleDocuments')} ({docs.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('maintenance')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === 'maintenance' ? 'bg-navy-900 text-white' : 'bg-white border border-slate-200 text-slate-700'}`}
        >
          <Wrench className="h-4 w-4" /> {t('maintenanceRegister')} ({maints.length})
        </button>
      </div>

      <ErrorAlert message={error} />

      <div className="card overflow-hidden">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : tab === 'docs' ? (
          docs.length === 0 ? <EmptyState message={t('noData')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">{t('lorry')}</th>
                    <th className="px-4 py-3 text-left">Document</th>
                    <th className="px-4 py-3 text-left">Number</th>
                    <th className="px-4 py-3 text-left">{t('issueDate')}</th>
                    <th className="px-4 py-3 text-left">{t('expiryDate')}</th>
                    <th className="px-4 py-3 text-left">{t('status')}</th>
                    <th className="px-4 py-3 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {docs.map((d) => (
                    <tr key={d.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-xs font-bold">{d.vehicle_reg}</td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                          {d.document_name} {d.is_demo && <DemoTag />}
                        </p>
                        <p className="text-[11px] uppercase text-slate-500">{d.doc_type.replace(/_/g, ' ')}</p>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">{d.document_number || '-'}</td>
                      <td className="px-4 py-2.5 text-xs">{formatDate(d.issue_date)}</td>
                      <td className="px-4 py-2.5 text-xs font-semibold">{formatDate(d.expiry_date)}</td>
                      <td className="px-4 py-2.5">{expiryBadge(d.days_left)}</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {d.storage_key && (
                            <button
                              type="button"
                              onClick={() => setPreview({ url: `/api/documents/${d.id}/file`, name: d.original_filename || d.document_name, mime: d.mime_type })}
                              className="btn-secondary py-1 px-2 text-xs"
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </button>
                          )}
                          {isOwner && (
                            <button
                              type="button"
                              onClick={async () => { if (window.confirm(t('confirmDelete'))) { await apiRequest(`/api/documents/${d.id}`, { method: 'DELETE' }); load(); } }}
                              className="btn-danger p-1.5"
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
          )
        ) : (
          maints.length === 0 ? <EmptyState message={t('noData')} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left">Service Date</th>
                    <th className="px-4 py-3 text-left">{t('lorry')}</th>
                    <th className="px-4 py-3 text-left">Work Performed</th>
                    <th className="px-4 py-3 text-left">Garage</th>
                    <th className="px-4 py-3 text-right">Cost</th>
                    <th className="px-4 py-3 text-left">Next Service</th>
                    <th className="px-4 py-3 text-right">{t('actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {maints.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">{formatDate(m.service_date)}</td>
                      <td className="px-4 py-2.5 text-xs font-bold">{m.vehicle_reg}</td>
                      <td className="px-4 py-2.5 text-xs">{m.work_performed} {m.is_demo && <DemoTag />}</td>
                      <td className="px-4 py-2.5 text-xs">{m.garage_name || '-'}</td>
                      <td className="px-4 py-2.5 text-right text-xs font-bold">{formatINR(m.repair_cost)}</td>
                      <td className="px-4 py-2.5 text-xs">{formatDate(m.next_service_date)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {m.storage_key && (
                          <button type="button" onClick={() => setPreview({ url: `/api/documents/maintenance/${m.id}/file`, name: m.original_filename || 'service_bill', mime: m.mime_type })} className="btn-secondary py-1 px-2 text-xs">
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>

      {/* Add Document Modal */}
      <Modal open={docModal} onClose={() => setDocModal(false)} title={t('addDocument')} size="md">
        <form onSubmit={handleAddDoc} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('lorry')}</label>
              <select className="input" value={docForm.vehicleId} onChange={(e) => setDocForm({ ...docForm, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Document Type</label>
              <select className="input" value={docForm.docType} onChange={(e) => setDocForm({ ...docForm, docType: e.target.value })}>
                <option value="rc">RC</option>
                <option value="insurance">Insurance</option>
                <option value="fitness_certificate">Fitness Certificate</option>
                <option value="puc">PUC</option>
                <option value="national_permit">National Permit</option>
                <option value="state_permit">State Permit</option>
                <option value="road_tax">Road Tax</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Document Name</label>
              <input type="text" required className="input" value={docForm.documentName} onChange={(e) => setDocForm({ ...docForm, documentName: e.target.value })} />
            </div>
            <div>
              <label className="label">Document Number</label>
              <input type="text" className="input" value={docForm.documentNumber} onChange={(e) => setDocForm({ ...docForm, documentNumber: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('issueDate')}</label>
              <input type="date" className="input" value={docForm.issueDate} onChange={(e) => setDocForm({ ...docForm, issueDate: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('expiryDate')}</label>
              <input type="date" className="input" value={docForm.expiryDate} onChange={(e) => setDocForm({ ...docForm, expiryDate: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Attachment (JPG/PNG/PDF/WebP)</label>
            <input type="file" accept=".jpg,.jpeg,.png,.pdf,.webp" className="input" onChange={(e) => setDocFile(e.target.files?.[0] || null)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setDocModal(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      {/* Add Maintenance Modal */}
      <Modal open={mntModal} onClose={() => setMntModal(false)} title={t('addMaintenance')} size="md">
        <form onSubmit={handleAddMnt} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{t('lorry')}</label>
              <select className="input" value={mntForm.vehicleId} onChange={(e) => setMntForm({ ...mntForm, vehicleId: e.target.value })}>
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.registration_number}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Service Date</label>
              <input type="date" required className="input" value={mntForm.serviceDate} onChange={(e) => setMntForm({ ...mntForm, serviceDate: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Work Performed</label>
            <textarea rows={2} required className="input" value={mntForm.workPerformed} onChange={(e) => setMntForm({ ...mntForm, workPerformed: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Garage Name</label>
              <input type="text" className="input" value={mntForm.garageName} onChange={(e) => setMntForm({ ...mntForm, garageName: e.target.value })} />
            </div>
            <div>
              <label className="label">Repair Cost (₹)</label>
              <input type="number" step="0.01" required className="input" value={mntForm.repairCost} onChange={(e) => setMntForm({ ...mntForm, repairCost: e.target.value })} />
            </div>
            <div>
              <label className="label">Odometer</label>
              <input type="number" className="input" value={mntForm.odometerReading} onChange={(e) => setMntForm({ ...mntForm, odometerReading: e.target.value })} />
            </div>
            <div>
              <label className="label">Next Service Date</label>
              <input type="date" className="input" value={mntForm.nextServiceDate} onChange={(e) => setMntForm({ ...mntForm, nextServiceDate: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Bill Attachment</label>
            <input type="file" accept=".jpg,.jpeg,.png,.pdf,.webp" className="input" onChange={(e) => setMntFile(e.target.files?.[0] || null)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setMntModal(false)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">{t('save')}</button>
          </div>
        </form>
      </Modal>

      <ReceiptPreviewModal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        title={preview?.name || 'Document Preview'}
        fileUrl={preview?.url || null}
        filename={preview?.name || 'document'}
        mimeType={preview?.mime}
      />
    </div>
  );
};
