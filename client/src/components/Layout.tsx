import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Truck,
  MapPinned,
  Receipt,
  CreditCard,
  Fuel,
  Wallet,
  Banknote,
  Users,
  TrendingUp,
  FileCheck2,
  FileSpreadsheet,
  Bell,
  Shield,
  UserCog,
  LogOut,
  Menu,
  X,
  Globe,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRealtime, useRealtimeRefresh } from '../context/RealtimeContext';
import { useI18n } from '../i18n';
import { apiRequest } from '../lib/api';

export const Layout: React.FC = () => {
  const { user, isOwner, logout } = useAuth();
  const { connected } = useRealtime();
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [demoMode, setDemoMode] = useState(false);

  const loadUnread = () => {
    apiRequest<{ unreadCount: number }>('/api/notifications')
      .then((res) => setUnreadCount(res.unreadCount || 0))
      .catch(() => {});
  };

  useEffect(() => {
    loadUnread();
    apiRequest<{ demoMode: boolean }>('/api/auth/config')
      .then((res) => setDemoMode(Boolean(res.demoMode)))
      .catch(() => {});
  }, []);

  useRealtimeRefresh(['notification:changed', 'system:mode'], loadUnread);

  const toggleLanguage = async (next: 'en' | 'te') => {
    setLang(next);
    try {
      await apiRequest('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ preferredLanguage: next }),
      });
    } catch {
      // keep local preference
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = isOwner
    ? [
        { to: '/', label: t('navDashboard'), icon: LayoutDashboard, end: true },
        { to: '/trips', label: t('navTrips'), icon: MapPinned },
        { to: '/receipts', label: t('navReceipts'), icon: Receipt },
        { to: '/fastag', label: t('navFastag'), icon: CreditCard },
        { to: '/fuel', label: t('navFuel'), icon: Fuel },
        { to: '/salaries', label: t('navSalaries'), icon: Wallet },
        { to: '/expenses', label: t('navExpenses'), icon: Banknote },
        { to: '/customers', label: t('navCustomers'), icon: Users },
        { to: '/pnl', label: t('navPnL'), icon: TrendingUp },
        { to: '/documents', label: t('navDocuments'), icon: FileCheck2 },
        { to: '/reports', label: t('navReports'), icon: FileSpreadsheet },
        { to: '/fleet', label: t('navFleet'), icon: Truck },
        { to: '/notifications', label: t('navNotifications'), icon: Bell, badge: unreadCount },
        { to: '/profile', label: t('navProfile'), icon: UserCog },
        { to: '/settings', label: t('navSettings'), icon: Shield },
      ]
    : [
        { to: '/', label: t('navDashboard'), icon: LayoutDashboard, end: true },
        { to: '/trips', label: t('navTrips'), icon: MapPinned },
        { to: '/receipts', label: t('navReceipts'), icon: Receipt },
        { to: '/fuel', label: t('navFuel'), icon: Fuel },
        { to: '/fastag', label: t('navFastag'), icon: CreditCard },
        { to: '/expenses', label: t('navExpenses'), icon: Banknote },
        { to: '/salaries', label: t('navMySalary'), icon: Wallet },
        { to: '/documents', label: t('navDocuments'), icon: FileCheck2 },
        { to: '/notifications', label: t('navNotifications'), icon: Bell, badge: unreadCount },
        { to: '/profile', label: t('navProfile'), icon: UserCog },
      ];

  const SidebarContent = () => (
    <div className="flex h-full flex-col bg-navy-900 text-slate-200">
      <div className="flex items-center justify-between px-4 py-5 border-b border-slate-800">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-xl bg-brand-orange flex items-center justify-center shrink-0 shadow-lg shadow-orange-900/30">
            <Truck className="h-5 w-5 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-white truncate">{t('brandShort')}</p>
            <p className="text-[11px] text-slate-400 truncate">Bethu Ramesh Transport</p>
          </div>
        </div>
        <button
          type="button"
          className="lg:hidden rounded-lg p-1 text-slate-400 hover:text-white"
          onClick={() => setSidebarOpen(false)}
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-orange text-white shadow-sm'
                    : 'text-slate-300 hover:bg-navy-800 hover:text-white'
                }`
              }
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="rounded-full bg-amber-400 text-navy-950 px-1.5 py-0.5 text-[10px] font-bold">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-800 p-3 space-y-2">
        <button
          type="button"
          onClick={() => {
            setSidebarOpen(false);
            navigate('/profile');
          }}
          className="w-full text-left rounded-lg bg-navy-800/80 hover:bg-navy-800 px-3 py-2.5 flex items-center justify-between gap-2 transition-colors"
        >
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{user?.fullName}</p>
            <p className="text-[11px] text-orange-400 font-medium">
              {isOwner ? t('ownerRole') : `${t('driverRole')} • ${user?.vehicleReg || ''}`}
            </p>
          </div>
          <UserCog className="h-4 w-4 text-slate-400 shrink-0" />
        </button>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-slate-800 hover:bg-red-600/90 px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
        >
          <LogOut className="h-4 w-4" />
          {t('logout')}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        <SidebarContent />
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/60" onClick={() => setSidebarOpen(false)} />
          <div className="relative w-72 max-w-[85vw] h-full z-10 shadow-2xl">
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 lg:px-6 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm sm:text-base font-bold text-navy-900 truncate">
                {t('brandName')}
              </p>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                TS25T2139 • TS20T2889
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Real-time connection status indicator */}
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                connected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-slate-100 text-slate-500 border-slate-200'
              }`}
              title={connected ? 'Live updates active' : 'Connecting...'}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {connected ? 'Live' : 'Sync'}
            </span>

            {/* Language Switcher EN / తెలుగు */}
            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
              <Globe className="h-3.5 w-3.5 text-slate-500 ml-1.5 mr-1 hidden sm:block" />
              <button
                type="button"
                onClick={() => toggleLanguage('en')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  lang === 'en'
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => toggleLanguage('te')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  lang === 'te'
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-navy-900'
                }`}
              >
                తెలుగు
              </button>
            </div>

            <button
              type="button"
              onClick={() => navigate('/notifications')}
              className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Notifications"
            >
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1 right-1 h-4 min-w-[16px] px-1 rounded-full bg-brand-orange text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {demoMode && (
          <div className="bg-amber-50 border-b border-amber-200/80 px-4 lg:px-6 py-1.5 text-[11px] font-medium text-amber-800 flex items-center justify-between">
            <span>{t('demoBanner')}</span>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
