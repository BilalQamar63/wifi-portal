/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Box, CircularProgress } from '@mui/material';
import type { RootState } from './store';
import { setAuthState, type UserRole } from './store/slices/authSlice';
import { useGetAuthStatusQuery } from './store/api/billingApi';
import { LoginPage } from './features/auth/LoginPage';
import { SuperAdminDashboard } from './features/superadmin/SuperAdminDashboard';
import { SuperAdminProvidersPage } from './features/superadmin/SuperAdminProvidersPage';
import { SuperAdminProviderSummaryPage } from './features/superadmin/SuperAdminProviderSummaryPage';
import {
  SuperAdminAuditLogsPage,
  SuperAdminSettlementsPage,
} from './features/superadmin/SuperAdminSettlementsPage';
import { ProviderDashboard } from './features/provider/ProviderDashboard';
import { ProviderAreasPage } from './features/provider/ProviderAreasPage';
import { ProviderWorkersPage } from './features/provider/ProviderWorkersPage';
import { ProviderCustomersPage } from './features/provider/ProviderCustomersPage';
import { ProviderCustomerProfilePage } from './features/provider/ProviderCustomerProfilePage';
import { ProviderInvoicesPage } from './features/provider/ProviderInvoicesPage';
import { ProviderPaymentsPage } from './features/provider/ProviderPaymentsPage';
import {
  ProviderHandoversPage,
  ProviderReportsPage,
  ProviderSettlementsPage,
} from './features/provider/ProviderOperationsPages';
import {
  WorkerCollectionsPage,
  WorkerCustomersPage,
  WorkerDashboardPage,
  WorkerHandoversPage,
} from './features/worker/WorkerPages';
import { CustomerPortalPage } from './features/portal/CustomerPortalPage';

function homeRouteForRole(role?: UserRole | null): string {
  if (role === 'SUPER_ADMIN') return '/superadmin';
  if (role === 'PROVIDER_ADMIN') return '/provider';
  if (role === 'WORKER') return '/worker';
  return '/login';
}

const RequireRole: React.FC<{ role: UserRole; children: React.ReactNode }> = ({
  role,
  children,
}) => {
  const user = useSelector((s: RootState) => s.auth.user);
  const initialized = useSelector((s: RootState) => s.auth.initialized);
  if (initialized === null) return null;
  if (!user) {
    return <Navigate to={role === 'SUPER_ADMIN' ? '/superadmin/login' : '/login'} replace />;
  }
  if (user.role !== role) return <Navigate to={homeRouteForRole(user.role)} replace />;
  return <>{children}</>;
};

const AppRouter: React.FC = () => {
  const dispatch = useDispatch();
  const { data, isLoading } = useGetAuthStatusQuery();
  const user = useSelector((s: RootState) => s.auth.user);

  useEffect(() => {
    if (data) {
      dispatch(setAuthState({ user: data.user, initialized: data.initialized }));
    }
  }, [data, dispatch]);

  if (isLoading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        {/* Login-free Customer Payment Portal */}
        <Route path="/pay/:token" element={<CustomerPortalPage />} />

        {/* Authentication */}
        <Route
          path="/login"
          element={user ? <Navigate to={homeRouteForRole(user.role)} replace /> : <LoginPage />}
        />
        <Route
          path="/superadmin/login"
          element={
            user ? (
              <Navigate to={homeRouteForRole(user.role)} replace />
            ) : (
              <LoginPage superAdminOnly />
            )
          }
        />

        {/* Super Admin Routes */}
        <Route
          path="/superadmin"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SuperAdminDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/superadmin/providers"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SuperAdminProvidersPage />
            </RequireRole>
          }
        />
        <Route
          path="/superadmin/providers/:id"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SuperAdminProviderSummaryPage />
            </RequireRole>
          }
        />
        <Route
          path="/superadmin/settlements"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SuperAdminSettlementsPage />
            </RequireRole>
          }
        />
        <Route
          path="/superadmin/audit-logs"
          element={
            <RequireRole role="SUPER_ADMIN">
              <SuperAdminAuditLogsPage />
            </RequireRole>
          }
        />

        {/* Provider Admin Routes */}
        <Route
          path="/provider"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/provider/areas"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderAreasPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/workers"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderWorkersPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/customers"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderCustomersPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/customers/:id"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderCustomerProfilePage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/invoices"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderInvoicesPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/payments"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderPaymentsPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/handovers"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderHandoversPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/reports"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderReportsPage />
            </RequireRole>
          }
        />
        <Route
          path="/provider/settlements"
          element={
            <RequireRole role="PROVIDER_ADMIN">
              <ProviderSettlementsPage />
            </RequireRole>
          }
        />

        {/* Worker Routes */}
        <Route
          path="/worker"
          element={
            <RequireRole role="WORKER">
              <WorkerDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="/worker/customers"
          element={
            <RequireRole role="WORKER">
              <WorkerCustomersPage />
            </RequireRole>
          }
        />
        <Route
          path="/worker/collections"
          element={
            <RequireRole role="WORKER">
              <WorkerCollectionsPage />
            </RequireRole>
          }
        />
        <Route
          path="/worker/handovers"
          element={
            <RequireRole role="WORKER">
              <WorkerHandoversPage />
            </RequireRole>
          }
        />

        {/* Root & Catch-all */}
        <Route path="*" element={<Navigate to={homeRouteForRole(user?.role)} replace />} />
      </Routes>
    </BrowserRouter>
  );
};

export default function App() {
  return <AppRouter />;
}
