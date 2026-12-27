import React, { useEffect, useState, useCallback } from 'react';
import { Bell, CheckCheck, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import { Badge, EmptyState, LoadingState, PageHeader } from '../components/ui';

export const NotificationsPage: React.FC = () => {
  const { isOwner } = useAuth();
  const { t, lang } = useI18n();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest('/api/notifications');
      setItems(res.notifications || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useRealtimeRefresh(['notification:changed', 'system:mode'], load);

  const markRead = async (id: number) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'PATCH' });
    load();
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    load();
  };

  const scan = async () => {
    await apiRequest('/api/notifications/scan', { method: 'POST' });
    load();
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('navNotifications')}
        subtitle="Real-time alerts for trips, receipts, pending payments, salaries, document expiries & maintenance due."
        actions={
          <>
            {isOwner && (
              <button type="button" onClick={scan} className="btn-secondary">
                <RefreshCw className="h-4 w-4" /> {t('scanAlerts')}
              </button>
            )}
            <button type="button" onClick={markAllRead} className="btn-primary">
              <CheckCheck className="h-4 w-4" /> {t('markAllRead')}
            </button>
          </>
        }
      />

      <div className="card divide-y divide-slate-100">
        {loading ? (
          <LoadingState message={t('loading')} />
        ) : items.length === 0 ? (
          <EmptyState message={t('noData')} />
        ) : (
          items.map((n) => (
            <div
              key={n.id}
              className={`p-4 flex items-start justify-between gap-3 ${n.is_read ? 'bg-white' : 'bg-orange-50/40'}`}
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className={`mt-0.5 rounded-lg p-2 shrink-0 ${n.severity === 'critical' ? 'bg-red-100 text-red-700' : n.severity === 'warning' ? 'bg-amber-100 text-amber-700' : n.severity === 'success' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'}`}>
                  <Bell className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-bold text-slate-900">
                      {lang === 'te' ? n.title_te : n.title_en}
                    </p>
                    {!n.is_read && <Badge className="bg-orange-100 text-orange-800 border-orange-200">New</Badge>}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {lang === 'te' ? n.message_te : n.message_en}
                  </p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {new Date(n.created_at).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>
              {!n.is_read && (
                <button type="button" onClick={() => markRead(n.id)} className="btn-secondary py-1 px-2.5 text-xs shrink-0">
                  Mark Read
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
