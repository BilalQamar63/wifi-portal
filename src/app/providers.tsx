'use client';

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Box, CircularProgress, CssBaseline, ThemeProvider } from '@mui/material';
import { Provider, useDispatch } from 'react-redux';
import { makeStore } from '../store';
import { appTheme } from '../theme/theme';
import { useGetAuthStatusQuery } from '../store/api/billingApi';
import { setAuthState } from '../store/slices/authSlice';
import type { AppDispatch } from '../store';
import { AuthLoadError } from '../App';

function AuthStatusLoader({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  const dispatch = useDispatch<AppDispatch>();
  const { data, isLoading, isError } = useGetAuthStatusQuery(undefined, { skip: !mounted });

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (data) {
      dispatch(setAuthState({ user: data.user, initialized: data.initialized }));
    }
  }, [data, dispatch]);

  if (!mounted || isLoading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (isError) return <AuthLoadError />;
  return children;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [store] = useState(makeStore);

  return (
    <Provider store={store}>
      <ThemeProvider theme={appTheme}>
        <CssBaseline />
        <AuthStatusLoader>{children}</AuthStatusLoader>
      </ThemeProvider>
    </Provider>
  );
}
