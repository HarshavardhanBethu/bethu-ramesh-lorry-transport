import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RealtimeProvider } from './context/RealtimeContext';
import { I18nProvider } from './i18n';
import { Layout } from './components/Layout';
import { LoadingState } from './components/ui';
import { LoginPage } from './pages/LoginPage';
import { OwnerDashboard } from './pages/OwnerDashboard';
import { DriverDashboard } from './pages/DriverDashboard';
import { TripsPage } from './pages/TripsPage';
import { ReceiptsPage } from './pages/ReceiptsPage';
import { FastagPage } from './pages/FastagPage';
import { FuelPage } from './pages/FuelPage';
import { SalariesPage } from './pages/SalariesPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { CustomersPage } from './pages/CustomersPage';
import { PnLPage } from './pages/PnLPage';
import { DocumentsPage } from './pages/DocumentsPage';
import { ReportsPage } from './pages/ReportsPage';
import { FleetPage } from './pages/FleetPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ProfilePage } from './pages/ProfilePage';

const RequireAuth: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingState message="Authenticating..." />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

const RequireOwner: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isOwner } = useAuth();
  if (!isOwner) return <Navigate to="/" replace />;
  return <>{children}</>;
};

const HomeDashboard: React.FC = () => {
  const { isOwner } = useAuth();
  return isOwner ? <OwnerDashboard /> : <DriverDashboard />;
};

const AppRoutes: React.FC = () => {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<HomeDashboard />} />
        <Route path="trips" element={<TripsPage />} />
        <Route path="receipts" element={<ReceiptsPage />} />
        <Route path="fastag" element={<FastagPage />} />
        <Route path="fuel" element={<FuelPage />} />
        <Route path="salaries" element={<SalariesPage />} />
        <Route path="expenses" element={<ExpensesPage />} />
        <Route path="documents" element={<DocumentsPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="profile" element={<ProfilePage />} />

        {/* Owner-only routes (also strictly enforced on backend APIs) */}
        <Route path="customers" element={<RequireOwner><CustomersPage /></RequireOwner>} />
        <Route path="pnl" element={<RequireOwner><PnLPage /></RequireOwner>} />
        <Route path="reports" element={<RequireOwner><ReportsPage /></RequireOwner>} />
        <Route path="fleet" element={<RequireOwner><FleetPage /></RequireOwner>} />
        <Route path="settings" element={<RequireOwner><SettingsPage /></RequireOwner>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <RealtimeProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </RealtimeProvider>
      </AuthProvider>
    </I18nProvider>
  );
}

export default App;
