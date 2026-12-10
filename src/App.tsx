'use client';

import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { Alert, Box, CircularProgress } from '@mui/material';
import { useRouter } from 'next/navigation';
import { useSelector } from 'react-redux';
import type { RootState } from './store';
import type { UserRole } from './store/slices/authSlice';

export function homeRouteForRole(role?: UserRole | null): string {
  if (role === 'SUPER_ADMIN') return '/superadmin';
  if (role === 'PROVIDER_ADMIN') return '/provider';
  if (role === 'WORKER') return '/worker';
  return '/login';
}

function LoadingScreen() {
  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
      <CircularProgress />
    </Box>
  );
}

export function RequireRole({
  role,
  children,
}: {
  role: UserRole;
  children: ReactNode;
}) {
  const router = useRouter();
  const user = useSelector((state: RootState) => state.auth.user);
  const initialized = useSelector((state: RootState) => state.auth.initialized);

  useEffect(() => {
    if (initialized === null) return;
    if (!user) router.replace('/login');
    else if (user.role !== role) router.replace(homeRouteForRole(user.role));
  }, [initialized, role, router, user]);

  if (initialized === null || !user || user.role !== role) return <LoadingScreen />;
  return children;
}

export function LoginRoute({ children }: { children: ReactNode }) {
  const router = useRouter();
  const user = useSelector((state: RootState) => state.auth.user);
  const initialized = useSelector((state: RootState) => state.auth.initialized);

  useEffect(() => {
    if (initialized !== null && user) router.replace(homeRouteForRole(user.role));
  }, [initialized, router, user]);

  if (initialized === null || user) return <LoadingScreen />;
  return children;
}

export function HomeRedirect() {
  const router = useRouter();
  const user = useSelector((state: RootState) => state.auth.user);
  const initialized = useSelector((state: RootState) => state.auth.initialized);

  useEffect(() => {
    if (initialized !== null) router.replace(homeRouteForRole(user?.role));
  }, [initialized, router, user]);

  return <LoadingScreen />;
}

export function AuthLoadError() {
  return (
    <Box sx={{ maxWidth: 520, mx: 'auto', p: 3 }}>
      <Alert severity="error">
        Could not verify your session. Check the server connection and reload the page.
      </Alert>
    </Box>
  );
}
