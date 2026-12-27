import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { Modal, ErrorAlert } from './ui';
import { apiFetchBlob, downloadAuthenticatedFile } from '../lib/api';

export const ReceiptPreviewModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  fileUrl: string | null;
  downloadUrl?: string | null;
  filename: string;
  mimeType?: string;
}> = ({ open, onClose, title, fileUrl, downloadUrl, filename, mimeType }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [resolvedMime, setResolvedMime] = useState<string>(mimeType || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    if (!open || !fileUrl) {
      setObjectUrl(null);
      return;
    }
    setLoading(true);
    setError(null);

    apiFetchBlob(fileUrl)
      .then(({ blob, contentType }) => {
        if (!active) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setResolvedMime(contentType || mimeType || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Unable to load private file preview');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, fileUrl, mimeType]);

  const isImage = resolvedMime.startsWith('image/');
  const isPdf = resolvedMime.includes('pdf');

  return (
    <Modal open={open} onClose={onClose} title={title} size="lg">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-sm text-slate-600 min-w-0">
            <FileText className="h-4 w-4 shrink-0 text-brand-orange" />
            <span className="truncate font-medium">{filename}</span>
          </div>
          <div className="flex items-center gap-2">
            {objectUrl && (
              <a
                href={objectUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary py-1.5 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open Tab
              </a>
            )}
            {(downloadUrl || fileUrl) && (
              <button
                type="button"
                onClick={() => downloadAuthenticatedFile(downloadUrl || fileUrl!, filename)}
                className="btn-blue py-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </button>
            )}
          </div>
        </div>

        <ErrorAlert message={error} />

        {loading && (
          <div className="flex items-center justify-center py-20 text-slate-500">
            <Loader2 className="h-6 w-6 animate-spin mr-2 text-brand-orange" /> Loading secure preview...
          </div>
        )}

        {!loading && objectUrl && isImage && (
          <div className="flex justify-center bg-slate-100 rounded-xl p-3 max-h-[65vh] overflow-auto">
            <img src={objectUrl} alt={filename} className="max-h-[60vh] object-contain rounded-lg shadow" />
          </div>
        )}

        {!loading && objectUrl && isPdf && (
          <iframe
            src={objectUrl}
            title={filename}
            className="w-full h-[65vh] rounded-xl border border-slate-200 bg-slate-100"
          />
        )}

        {!loading && objectUrl && !isImage && !isPdf && (
          <div className="py-12 text-center text-slate-600">
            Preview unavailable for this file type. Use Download above.
          </div>
        )}
      </div>
    </Modal>
  );
};
