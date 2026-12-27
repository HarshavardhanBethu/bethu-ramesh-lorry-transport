import React, { useEffect, useState, useCallback } from 'react';
import { Shield, DatabaseBackup, KeyRound, History, UserX, UserCheck, Trash2 } from 'lucide-react';
import { apiRequest, downloadAuthenticatedFile } from '../lib/api';
import { useI18n } from '../i18n';
import { Badge, ErrorAlert, LoadingState, Modal, PageHeader } from '../components/ui';

export const SettingsPage: React.FC = () => {
  const { t } = useI18n();
  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [requireApproval, setRequireApproval] = useState(false);
  const [resetTarget, setResetTarget] = useState<any>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, lRes, appRes] = await Promise.all([
        apiRequest('/api/auth/users'),
        apiRequest('/api/audit?limit=80'),
        apiRequest('/api/auth/settings/approval'),
      ]);
      setUsers(uRes.users || []);
      setLogs(lRes.logs || []);
      setRequireApproval(Boolean(appRes.requireDriverApproval));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const toggleApprovalSetting = async () => {
    try {
      const res = await apiRequest<{ requireDriverApproval: boolean }>('/api/auth/settings/approval', {
        method: 'PATCH',
        body: JSON.stringify({ requireDriverApproval: !requireApproval }),
      });
      setRequireApproval(res.requireDriverApproval);
      setMsg(
        `Driver signup approval requirement turned ${res.requireDriverApproval ? 'ON' : 'OFF'}.`
      );
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleResetDriverPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await apiRequest(`/api/auth/users/${resetTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ resetPassword: resetPwd }),
      });
      setMsg(`Password reset for ${resetTarget.username}. Old sessions revoked.`);
      setResetTarget(null);
      setResetPwd('');
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const toggleActive = async (u: any) => {
    try {
      await apiRequest(`/api/auth/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !u.is_active }),
      });
      setMsg(`Account ${u.username} ${!u.is_active ? 'activated' : 'deactivated'}.`);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const revokeSessions = async (u: any) => {
    await apiRequest(`/api/auth/users/${u.id}/revoke-sessions`, { method: 'POST' });
    setMsg(`All active sessions revoked for ${u.username}.`);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify(pwdForm),
      });
      setMsg('Password updated successfully.');
      setPwdForm({ currentPassword: '', newPassword: '' });
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('navSettings')}
        subtitle="Manage account permissions, session revocation, password security, audit logs & database backups."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm('Clear all DEMO sample records? Real records, owner/driver accounts, and TS25T2139 / TS20T2889 will be kept safe.')) return;
                try {
                  await apiRequest('/api/audit/clear-demo', { method: 'POST' });
                  setMsg('All DEMO records removed. Live production records preserved.');
                  load();
                } catch (err: any) {
                  setError(err.message);
                }
              }}
              className="btn-danger"
            >
              <Trash2 className="h-4 w-4" /> Clear Demo Data
            </button>
            <button
              type="button"
              onClick={() => downloadAuthenticatedFile('/api/audit/backup', 'BRLT_Backup.json')}
              className="btn-blue"
            >
              <DatabaseBackup className="h-4 w-4" /> Export DB Backup (JSON)
            </button>
          </div>
        }
      />

      {msg && <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-sm font-medium text-emerald-800">{msg}</div>}
      <ErrorAlert message={error} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Account Permissions */}
        <div className="card p-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Shield className="h-4 w-4 text-brand-orange" /> User Accounts &amp; RBAC
            </h3>
            <button
              type="button"
              onClick={toggleApprovalSetting}
              className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                requireApproval
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
              }`}
            >
              Driver Approval: {requireApproval ? 'ON (Owner approves)' : 'OFF (Instant signup)'}
            </button>
          </div>
          {loading ? <LoadingState /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left">User</th>
                    <th className="px-3 py-2 text-left">Role</th>
                    <th className="px-3 py-2 text-left">Lorry</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2.5">
                        <p className="font-bold text-slate-900">{u.full_name}</p>
                        <p className="font-mono text-slate-500">{u.username}</p>
                      </td>
                      <td className="px-3 py-2.5 uppercase font-semibold">{u.role}</td>
                      <td className="px-3 py-2.5 font-semibold text-brand-orange">{u.vehicle_reg || 'All'}</td>
                      <td className="px-3 py-2.5">
                        <Badge className={u.is_active ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-red-50 text-red-700 border-red-200'}>
                          {u.is_active ? 'Active' : 'Disabled'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        {u.role !== 'owner' && (
                          <button
                            type="button"
                            onClick={() => { setResetTarget(u); setResetPwd(''); }}
                            className="btn-secondary py-1 px-2 text-[11px]"
                          >
                            Reset Pwd
                          </button>
                        )}
                        <button type="button" onClick={() => revokeSessions(u)} className="btn-secondary py-1 px-2 text-[11px]">
                          Revoke Sessions
                        </button>
                        {u.role !== 'owner' && (
                          <button type="button" onClick={() => toggleActive(u)} className={u.is_active ? 'btn-danger py-1 px-2 text-[11px]' : 'btn-blue py-1 px-2 text-[11px]'}>
                            {u.is_active ? <><UserX className="h-3 w-3" /> Disable</> : <><UserCheck className="h-3 w-3" /> Approve / Enable</>}
                          </button>
                        )}
                        {u.role !== 'owner' && !u.is_active && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Delete/reject account ${u.username}?`)) return;
                              try {
                                await apiRequest(`/api/auth/users/${u.id}`, { method: 'DELETE' });
                                setMsg(`Account ${u.username} removed.`);
                                load();
                              } catch (err: any) {
                                setError(err.message);
                              }
                            }}
                            className="btn-danger py-1 px-2 text-[11px]"
                          >
                            <Trash2 className="h-3 w-3" /> Reject
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Change Own Password */}
        <div className="card p-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-3">
            <KeyRound className="h-4 w-4 text-brand-blue" /> Change Owner Password
          </h3>
          <form onSubmit={handlePasswordChange} className="space-y-3">
            <div>
              <label className="label">Current Password</label>
              <input type="password" required className="input" value={pwdForm.currentPassword} onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })} />
            </div>
            <div>
              <label className="label">New Password (min 8 chars)</label>
              <input type="password" required minLength={8} className="input" value={pwdForm.newPassword} onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })} />
            </div>
            <button type="submit" className="btn-primary w-full">Update Password</button>
          </form>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="card overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center gap-2">
          <History className="h-4 w-4 text-slate-600" />
          <h3 className="text-sm font-bold text-slate-900">Security &amp; Activity Audit Logs</h3>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2 text-left">Time</th>
                <th className="px-4 py-2 text-left">User</th>
                <th className="px-4 py-2 text-left">Action</th>
                <th className="px-4 py-2 text-left">Summary</th>
                <th className="px-4 py-2 text-left">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 whitespace-nowrap text-slate-500">{new Date(l.created_at).toLocaleString('en-IN')}</td>
                  <td className="px-4 py-2 font-mono font-semibold">{l.username || '-'} ({l.role || '-'})</td>
                  <td className="px-4 py-2 font-mono text-brand-blue font-semibold">{l.action}</td>
                  <td className="px-4 py-2 text-slate-700">{l.summary}</td>
                  <td className="px-4 py-2 font-mono text-slate-400">{l.ip_address || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={Boolean(resetTarget)} onClose={() => setResetTarget(null)} title={`Reset Password — ${resetTarget?.username || ''}`} size="sm">
        <form onSubmit={handleResetDriverPassword} className="space-y-3">
          <label className="label">New Password (min 8 characters)</label>
          <input
            type="password"
            required
            minLength={8}
            className="input"
            value={resetPwd}
            onChange={(e) => setResetPwd(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setResetTarget(null)}>{t('cancel')}</button>
            <button type="submit" className="btn-primary">Reset Password</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
