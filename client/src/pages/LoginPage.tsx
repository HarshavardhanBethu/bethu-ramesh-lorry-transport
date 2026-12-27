
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Truck,
  Lock,
  User as UserIcon,
  ShieldCheck,
  Globe,
  Phone,
  CheckCircle2,
  UserPlus,
  KeyRound,
  AlertCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';
import type { User } from '../types';
import { ErrorAlert, Modal } from '../components/ui';

type AccountRoleKey = 'owner' | 'driver1' | 'driver2';

interface SlotInfo {
  registered: boolean;
  active?: boolean;
  username: string | null;
  fullName: string;
  subtitle?: string;
  vehicleReg?: string;
}

interface AuthConfig {
  allowFirstOwnerSetup: boolean;
  requireDriverApproval: boolean;
  slots?: {
    owner?: SlotInfo;
    driver1?: SlotInfo;
    driver2?: SlotInfo;
  };
}

export const LoginPage: React.FC = () => {
  const { login, setSession } = useAuth();
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [roleKey, setRoleKey] = useState<AccountRoleKey>('owner');

  // Sign In fields
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Sign Up fields
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [signupUsername, setSignupUsername] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Forgot Password modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotId, setForgotId] = useState('');
  const [forgotMsg, setForgotMsg] = useState<string | null>(null);
  const [forgotErr, setForgotErr] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [cfg, setCfg] = useState<AuthConfig | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiRequest<AuthConfig>('/api/auth/config');

      setCfg(res);

      if (res?.allowFirstOwnerSetup) {
        setMode('signup');
        setRoleKey('owner');
      }
    } catch {
      // Keep the login page usable if configuration is temporarily unavailable.
      setCfg(null);
    }
  }, []);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const roleCards: {
    key: AccountRoleKey;
    title: string;
    subtitle: string;
    registered: boolean;
    activeClass: string;
  }[] = [
    {
      key: 'owner',
      title: 'Owner',
      subtitle: cfg?.slots?.owner?.registered
        ? cfg.slots.owner.fullName || 'Bethu Ramesh'
        : 'Bethu Ramesh',
      registered: Boolean(cfg?.slots?.owner?.registered),
      activeClass: 'border-navy-900 bg-navy-900 text-white shadow-sm',
    },
    {
      key: 'driver1',
      title: 'Driver 1',
      subtitle: 'TS25T2139',
      registered: Boolean(cfg?.slots?.driver1?.registered),
      activeClass: 'border-brand-orange bg-brand-orange text-white shadow-sm',
    },
    {
      key: 'driver2',
      title: 'Driver 2',
      subtitle: 'TS20T2889',
      registered: Boolean(cfg?.slots?.driver2?.registered),
      activeClass: 'border-brand-blue bg-brand-blue text-white shadow-sm',
    },
  ];

  const selectRole = (key: AccountRoleKey) => {
    setRoleKey(key);
    setError(null);
    setSuccessMsg(null);

    const slot = cfg?.slots?.[key];

    if (mode === 'login' && slot?.username) {
      setLoginUsername(slot.username);
    } else if (mode === 'signup') {
      if (key === 'owner' && !fullName) {
        setFullName('Bethu Ramesh');
      }
    }
  };

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setError(null);
    setSuccessMsg(null);

    if (next === 'login') {
      const slot = cfg?.slots?.[roleKey];

      if (slot?.username) {
        setLoginUsername(slot.username);
      }
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!loginUsername.trim() || !loginPassword) {
      setError('Please enter both username (or mobile number) and password.');
      return;
    }

    setSubmitting(true);

    try {
      await login(loginUsername.trim(), loginPassword, roleKey);
      navigate('/', { replace: true });
    } catch (err: any) {
      setError(err.message || 'Invalid username or password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedUser = signupUsername.trim().toLowerCase();

    if (
      !trimmedName ||
      !trimmedPhone ||
      !trimmedUser ||
      !signupPassword ||
      !confirmPassword
    ) {
      setError('All fields are required. Please fill in every field.');
      return;
    }

    if (!/^\d{10}$/.test(trimmedPhone)) {
      setError('Please enter a valid 10-digit mobile number (digits only).');
      return;
    }

    if (
      trimmedUser.length < 3 ||
      /\s/.test(trimmedUser) ||
      !/^[a-zA-Z0-9._-]+$/.test(trimmedUser)
    ) {
      setError('Username must be at least 3 characters with no spaces (letters, numbers, ., _, -).');
      return;
    }

    if (signupPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (signupPassword !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    setSubmitting(true);

    try {
      const res = await apiRequest<{
        mode: 'auto_login' | 'pending_approval';
        message: string;
        token?: string;
        user?: User;
      }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          accountType: roleKey,
          fullName: trimmedName,
          phone: trimmedPhone,
          username: trimmedUser,
          password: signupPassword,
          confirmPassword,
        }),
      });

      if (res.mode === 'auto_login' && res.token && res.user) {
        setSession(res.token, res.user);
        navigate('/', { replace: true });
        return;
      }

      setSuccessMsg(res.message);
      setSignupPassword('');
      setConfirmPassword('');
      await loadConfig();
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please check your details.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotErr(null);
    setForgotMsg(null);

    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier: forgotId.trim() }),
      });

      setForgotMsg(res.message);
    } catch (err: any) {
      setForgotErr(err.message || 'Could not submit reset request');
    }
  };

  const selectedSlotInfo = cfg?.slots?.[roleKey];

  const isOwnerBlockedOnSignup =
    mode === 'signup' &&
    roleKey === 'owner' &&
    Boolean(cfg?.slots?.owner?.registered);

  const isDriverTakenOnSignup =
    mode === 'signup' &&
    (roleKey === 'driver1' || roleKey === 'driver2') &&
    Boolean(selectedSlotInfo?.registered);

  return (
    <div className="min-h-screen bg-navy-900 flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="lg:w-1/2 p-8 lg:p-14 flex flex-col justify-between bg-gradient-to-br from-navy-950 via-navy-900 to-slate-800 text-white relative overflow-hidden">
        <div className="absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-brand-orange/10 blur-3xl pointer-events-none" />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-12 w-12 rounded-2xl bg-brand-orange flex items-center justify-center shadow-xl shadow-orange-900/40">
              <Truck className="h-6 w-6 text-white" />
            </div>

            <div>
              <h1 className="text-lg font-extrabold tracking-tight">
                {t('brandName')}
              </h1>
              <p className="text-xs text-slate-400">
                Digital Fleet &amp; Load Operations
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-1">
            <Globe className="h-3.5 w-3.5 text-slate-400 ml-1" />

            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-1 text-xs font-semibold rounded ${
                lang === 'en'
                  ? 'bg-brand-orange text-white'
                  : 'text-slate-300'
              }`}
            >
              EN
            </button>

            <button
              type="button"
              onClick={() => setLang('te')}
              className={`px-2 py-1 text-xs font-semibold rounded ${
                lang === 'te'
                  ? 'bg-brand-orange text-white'
                  : 'text-slate-300'
              }`}
            >
              తెలుగు
            </button>
          </div>
        </div>

        <div className="my-12 lg:my-0 space-y-6">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-orange-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Role-Based Access • Private Receipt Storage
          </span>

          <h2 className="text-3xl lg:text-4xl font-extrabold leading-tight">
            Manage Trips, Receipts, Diesel, FASTag &amp; Profit in One Place.
          </h2>

          <p className="text-slate-300 text-sm lg:text-base max-w-lg">
            Complete fleet operations for <strong>TS25T2139</strong> and{' '}
            <strong>TS20T2889</strong> with Owner financial controls, isolated
            Driver profiles, live real-time updates, and bilingual English /
            Telugu support.
          </p>

          <div className="grid grid-cols-2 gap-4 max-w-md pt-2">
            <div className="rounded-xl bg-white/5 border border-white/10 p-4">
              <p className="text-xs text-slate-400 uppercase font-semibold">
                Lorry 1
              </p>
              <p className="text-lg font-bold text-white mt-0.5">
                TS25T2139
              </p>
              <p className="text-xs text-orange-300 mt-1">
                {cfg?.slots?.driver1?.registered
                  ? cfg.slots.driver1.fullName
                  : 'Driver 1 — Open'}
              </p>
            </div>

            <div className="rounded-xl bg-white/5 border border-white/10 p-4">
              <p className="text-xs text-slate-400 uppercase font-semibold">
                Lorry 2
              </p>
              <p className="text-lg font-bold text-white mt-0.5">
                TS20T2889
              </p>
              <p className="text-xs text-blue-300 mt-1">
                {cfg?.slots?.driver2?.registered
                  ? cfg.slots.driver2.fullName
                  : 'Driver 2 — Open'}
              </p>
            </div>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          © {new Date().getFullYear()} Bethu Ramesh Lorry Transport
        </p>
      </div>

      {/* Right Auth Card */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-10 bg-slate-50">
        <div className="w-full max-w-md card p-6 sm:p-8 shadow-xl">
          {/* Sign In / Sign Up Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 mb-4 border border-slate-200">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-lg py-2 text-sm font-bold transition-colors ${
                mode === 'login'
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              {t('login')}
            </button>

            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`rounded-lg py-2 text-sm font-bold transition-colors inline-flex items-center justify-center gap-1.5 ${
                mode === 'signup'
                  ? 'bg-brand-orange text-white shadow-sm'
                  : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              <UserPlus className="h-4 w-4" />
              {t('signup')}
            </button>
          </div>

          {/* 3 Role Selector Buttons */}
          <div className="grid grid-cols-3 gap-2 mb-5">
            {roleCards.map((rc) => {
              const active = roleKey === rc.key;

              return (
                <button
                  key={rc.key}
                  type="button"
                  onClick={() => selectRole(rc.key)}
                  className={`rounded-xl border px-2 py-2.5 text-center transition-all ${
                    active
                      ? rc.activeClass
                      : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                  }`}
                >
                  <p className="text-xs font-extrabold">{rc.title}</p>

                  <p
                    className={`text-[10px] truncate mt-0.5 ${
                      active ? 'text-white/90' : 'text-slate-500'
                    }`}
                  >
                    {rc.subtitle}
                  </p>

                  {mode === 'signup' && (
                    <span
                      className={`inline-block mt-1 rounded-full px-1.5 py-0.2 text-[9px] font-bold uppercase ${
                        rc.registered
                          ? active
                            ? 'bg-white/25 text-white'
                            : 'bg-slate-200 text-slate-600'
                          : active
                            ? 'bg-white/25 text-white'
                            : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {rc.registered ? 'Registered' : 'Available'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <h3 className="text-xl font-bold text-navy-900">
            {mode === 'login'
              ? `Sign In as ${
                  roleKey === 'owner'
                    ? 'Owner'
                    : roleKey === 'driver1'
                      ? 'Driver 1'
                      : 'Driver 2'
                }`
              : `Register ${
                  roleKey === 'owner'
                    ? 'Owner – Bethu Ramesh'
                    : roleKey === 'driver1'
                      ? 'Driver 1 – TS25T2139'
                      : 'Driver 2 – TS20T2889'
                }`}
          </h3>

          <p className="text-xs text-slate-500 mt-1">
            {mode === 'login'
              ? 'Sign in with your registered username or 10-digit mobile number.'
              : roleKey === 'owner'
                ? 'Creates the administrator Owner account with full access (no approval needed).'
                : cfg?.requireDriverApproval
                  ? 'Driver approval is enabled — Owner approves your account in Settings & Security.'
                  : `Creates your ${
                      roleKey === 'driver1' ? 'TS25T2139' : 'TS20T2889'
                    } profile and signs you in immediately.`}
          </p>

          {successMsg && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <ErrorAlert message={error} />

              <div>
                <label className="label">{t('username')}</label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    className="input pl-9"
                    placeholder="Username or 10-digit mobile"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="label mb-0">{t('password')}</label>
                  <button
                    type="button"
                    onClick={() => {
                      setForgotOpen(true);
                      setForgotId(loginUsername);
                      setForgotMsg(null);
                      setForgotErr(null);
                    }}
                    className="text-xs font-semibold text-brand-blue hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>

                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    className="input pl-9"
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full py-2.5 text-sm"
              >
                {submitting ? t('loading') : t('login')}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignup} className="mt-5 space-y-3.5" noValidate>
              {(isOwnerBlockedOnSignup || isDriverTakenOnSignup) && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {isOwnerBlockedOnSignup
                      ? 'Owner account is already registered. Switch to Sign In to access the Owner Dashboard.'
                      : `${
                          roleKey === 'driver1'
                            ? 'Driver 1 (TS25T2139)'
                            : 'Driver 2 (TS20T2889)'
                        } is already registered. Switch to Sign In or contact the Owner.`}
                  </span>
                </div>
              )}

              <ErrorAlert message={error} />

              <div>
                <label className="label">{t('fullName')}</label>
                <div className="relative">
                  <UserIcon className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    className="input pl-9"
                    placeholder={
                      roleKey === 'owner'
                        ? 'Bethu Ramesh'
                        : 'Driver full name'
                    }
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="label">10-Digit Mobile Number</label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    required
                    className="input pl-9 font-mono"
                    placeholder="e.g. 9848011223"
                    value={phone}
                    onChange={(e) =>
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                  />
                </div>
              </div>

              <div>
                <label className="label">Username (no spaces)</label>
                <input
                  type="text"
                  required
                  className="input font-mono"
                  placeholder={
                    roleKey === 'owner'
                      ? 'e.g. bethuramesh'
                      : roleKey === 'driver1'
                        ? 'e.g. driver1'
                        : 'e.g. driver2'
                  }
                  value={signupUsername}
                  onChange={(e) => setSignupUsername(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="label">Password (min 8)</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    className="input"
                    placeholder="Min 8 chars"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                  />
                </div>

                <div>
                  <label className="label">Confirm Password</label>
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    className="input"
                    placeholder="Re-enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  submitting ||
                  isOwnerBlockedOnSignup ||
                  isDriverTakenOnSignup
                }
                className="btn-primary w-full py-2.5 text-sm"
              >
                {submitting
                  ? t('loading')
                  : roleKey === 'owner'
                    ? 'Create Owner Account'
                    : roleKey === 'driver1'
                      ? 'Register Driver 1 (TS25T2139)'
                      : 'Register Driver 2 (TS20T2889)'}
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Forgot Password Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Forgot Password / Reset Access"
        size="sm"
      >
        <form onSubmit={handleForgotSubmit} className="space-y-3">
          <p className="text-xs text-slate-600">
            Enter your username or 10-digit mobile number. Drivers will notify
            the Owner immediately for a password reset.
          </p>

          <ErrorAlert message={forgotErr} />

          {forgotMsg && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800">
              {forgotMsg}
            </div>
          )}

          <div className="relative">
            <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              required
              className="input pl-9"
              placeholder="Username or 10-digit mobile"
              value={forgotId}
              onChange={(e) => setForgotId(e.target.value)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setForgotOpen(false)}
            >
              {t('close')}
            </button>

            <button type="submit" className="btn-primary">
              Request Reset
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
