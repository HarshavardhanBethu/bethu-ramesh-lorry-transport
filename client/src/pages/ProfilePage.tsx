import React, { useEffect, useState } from 'react';
import { UserCog, KeyRound, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';
import { ErrorAlert, PageHeader } from '../components/ui';

export const ProfilePage: React.FC = () => {
  const { user, refreshUser, isOwner } = useAuth();
  const { t, lang, setLang } = useI18n();

  const [form, setForm] = useState({
    fullName: '',
    username: '',
    phone: '',
    email: '',
    preferredLanguage: 'en' as 'en' | 'te',
  });
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setForm({
        fullName: user.fullName || '',
        username: user.username || '',
        phone: user.phone || '',
        email: user.email || '',
        preferredLanguage: user.preferredLanguage || lang,
      });
    }
  }, [user, lang]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setProfileMsg(null);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: form.fullName.trim(),
          username: form.username.trim(),
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          preferredLanguage: form.preferredLanguage,
        }),
      });
      setLang(form.preferredLanguage);
      await refreshUser();
      setProfileMsg('Profile updated successfully!');
    } catch (err: any) {
      setError(err.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPwdMsg(null);
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setError('New password and confirm password do not match.');
      return;
    }
    setSavingPwd(true);
    try {
      const res = await apiRequest<{ token: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
        }),
      });
      if (res.token) {
        sessionStorage.setItem('brlt_token', res.token);
      }
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwdMsg('Password changed successfully!');
    } catch (err: any) {
      setError(err.message || 'Failed to change password');
    } finally {
      setSavingPwd(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <PageHeader
        title={t('navProfile')}
        subtitle={
          isOwner
            ? 'Update your Owner name, phone number, login username, and password.'
            : `Update your real name, phone number, login username, and password (${user?.vehicleReg || ''}).`
        }
      />

      <ErrorAlert message={error} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Edit Profile Card */}
        <div className="card p-5">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-4">
            <UserCog className="h-4 w-4 text-brand-orange" /> Account Details
          </h3>

          {profileMsg && (
            <div className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {profileMsg}
            </div>
          )}

          <form onSubmit={handleSaveProfile} className="space-y-3.5">
            <div>
              <label className="label">{t('fullName')}</label>
              <input
                type="text"
                required
                className="input"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            </div>

            <div>
              <label className="label">{t('phoneNumber')}</label>
              <input
                type="tel"
                className="input"
                placeholder="10-digit mobile number"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>

            <div>
              <label className="label">Login Username</label>
              <input
                type="text"
                required
                minLength={3}
                className="input font-mono"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
              />
            </div>

            <div>
              <label className="label">Email (optional)</label>
              <input
                type="email"
                className="input"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>

            <div>
              <label className="label">Preferred Language</label>
              <select
                className="input"
                value={form.preferredLanguage}
                onChange={(e) =>
                  setForm({ ...form, preferredLanguage: e.target.value as 'en' | 'te' })
                }
              >
                <option value="en">English</option>
                <option value="te">తెలుగు (Telugu)</option>
              </select>
            </div>

            <button type="submit" disabled={savingProfile} className="btn-primary w-full py-2.5">
              {savingProfile ? t('loading') : t('save')}
            </button>
          </form>
        </div>

        {/* Change Password Card */}
        <div className="card p-5">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 mb-4">
            <KeyRound className="h-4 w-4 text-brand-blue" /> Change Password
          </h3>

          {pwdMsg && (
            <div className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {pwdMsg}
            </div>
          )}

          <form onSubmit={handleSavePassword} className="space-y-3.5">
            <div>
              <label className="label">Current Password</label>
              <input
                type="password"
                required
                className="input"
                value={pwdForm.currentPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
              />
            </div>
            <div>
              <label className="label">New Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                className="input"
                value={pwdForm.newPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Confirm New Password</label>
              <input
                type="password"
                required
                minLength={8}
                className="input"
                value={pwdForm.confirmPassword}
                onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
              />
            </div>
            <button type="submit" disabled={savingPwd} className="btn-blue w-full py-2.5">
              {savingPwd ? t('loading') : 'Update Password'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
