import React, { useState, useRef } from 'react';
import { UploadCloud, X, FileText, Image as ImageIcon, ShieldCheck, CheckCircle2 } from 'lucide-react';
import { Modal, ErrorAlert } from './ui';
import { apiRequest } from '../lib/api';
import { formatFileSize, RECEIPT_CATEGORIES } from '../lib/format';
import { useI18n } from '../i18n';
import type { TranslationKey } from '../i18n/en';

export const ReceiptUploaderModal: React.FC<{
  open: boolean;
  onClose: () => void;
  tripId: number | null;
  tripCode?: string;
  onUploaded?: () => void;
  defaultCategory?: string;
}> = ({ open, onClose, tripId, tripCode, onUploaded, defaultCategory = 'diesel_bill' }) => {
  const { t } = useI18n();
  const [category, setCategory] = useState(defaultCategory);
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFilesSelected = (list: FileList | null) => {
    if (!list) return;
    const accepted = Array.from(list).filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type)
    );
    if (accepted.length < list.length) {
      setError('Some files were skipped. Allowed: JPG, JPEG, PNG, PDF, WebP.');
    } else {
      setError(null);
    }
    setFiles((prev) => [...prev, ...accepted].slice(0, 15));
  };

  const handleUpload = async () => {
    if (!tripId) return;
    if (files.length === 0) {
      setError('Please select at least one receipt file.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('tripId', String(tripId));
      fd.append('category', category);
      if (notes.trim()) fd.append('notes', notes.trim());
      files.forEach((f) => fd.append('files', f));
      const res = await apiRequest('/api/receipts/upload', {
        method: 'POST',
        body: fd,
      });
      setDoneCount(res.receipts?.length || files.length);
      setFiles([]);
      setNotes('');
      onUploaded?.();
      setTimeout(() => {
        setDoneCount(null);
        onClose();
      }, 900);
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        setDoneCount(null);
        setError(null);
        onClose();
      }}
      title={`${t('uploadReceipts')}${tripCode ? ` — ${tripCode}` : ''}`}
      size="md"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{t('privateStorageBadge')} — Authenticated access enforced server-side.</span>
        </div>

        <ErrorAlert message={error} />

        {doneCount !== null && (
          <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm font-semibold text-emerald-700 flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5" /> Uploaded {doneCount} receipt(s) securely!
          </div>
        )}

        <div>
          <label className="label">{t('receiptCategory')}</label>
          <select
            className="input"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {RECEIPT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {t(`rcp_${cat}` as TranslationKey)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">{t('notes')}</label>
          <input
            type="text"
            className="input"
            placeholder="Optional bill note, station, toll plaza..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleFilesSelected(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className="cursor-pointer rounded-xl border-2 border-dashed border-slate-300 hover:border-brand-orange bg-slate-50 hover:bg-orange-50/40 p-6 text-center transition-colors"
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".jpg,.jpeg,.png,.pdf,.webp,image/jpeg,image/png,image/webp,application/pdf"
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
          <UploadCloud className="h-9 w-9 mx-auto text-brand-orange mb-2" />
          <p className="text-sm font-semibold text-slate-800">{t('selectFiles')}</p>
          <p className="text-xs text-slate-500 mt-1">{t('multipleAllowed')}</p>
        </div>

        {files.length > 0 && (
          <ul className="space-y-2 max-h-48 overflow-y-auto">
            {files.map((f, idx) => (
              <li
                key={`${f.name}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {f.type.startsWith('image/') ? (
                    <ImageIcon className="h-4 w-4 text-blue-600 shrink-0" />
                  ) : (
                    <FileText className="h-4 w-4 text-red-600 shrink-0" />
                  )}
                  <span className="truncate font-medium text-slate-800">{f.name}</span>
                  <span className="text-slate-400 shrink-0">({formatFileSize(f.size)})</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-slate-400 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={uploading || files.length === 0}
            onClick={handleUpload}
          >
            <UploadCloud className="h-4 w-4" />
            {uploading ? 'Uploading...' : `${t('upload')} (${files.length})`}
          </button>
        </div>
      </div>
    </Modal>
  );
};
