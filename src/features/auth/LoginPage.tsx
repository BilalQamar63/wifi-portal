import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  TextField,
  Typography,
} from '@mui/material';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import type { RootState } from '../../store';
import { setAuthState, setUser } from '../../store/slices/authSlice';
import {
  useLoginMutation,
  useSuperAdminLoginMutation,
  useSetupPlatformMutation,
} from '../../store/api/billingApi';

export const LoginPage: React.FC<{ superAdminOnly?: boolean }> = ({ superAdminOnly = false }) => {
  const initialized = useSelector((s: RootState) => s.auth.initialized);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [login, { isLoading: loggingIn }] = useLoginMutation();
  const [superAdminLogin] = useSuperAdminLoginMutation();
  const [setupPlatform, { isLoading: settingUp }] = useSetupPlatformMutation();

  // Login form state
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // Setup form state
  const [adminName, setAdminName] = useState('Platform Administrator');
  const [seedDemoData, setSeedDemoData] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const routeForRole = (role: string) => {
    if (role === 'SUPER_ADMIN') return '/superadmin';
    if (role === 'PROVIDER_ADMIN') return '/provider';
    return '/worker';
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const loginMutation = superAdminOnly ? superAdminLogin : login;
      const res = await loginMutation({ phone, password }).unwrap();
      dispatch(setUser(res.user));
      navigate(routeForRole(res.user.role));
    } catch (err: any) {
      setErrorMsg(err?.data?.error || 'Sign in failed');
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const res = await setupPlatform({
        name: adminName,
        phone,
        password,
        seedDemoData,
      }).unwrap();
      dispatch(setAuthState({ user: res.user, initialized: true }));
      navigate('/superadmin');
    } catch (err: any) {
      setErrorMsg(err?.data?.error || 'Platform initialization failed');
    }
  };

  if (initialized === null) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
        <Typography color="text.secondary">Loading platform...</Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        backgroundColor: '#F8FAFC',
        p: 2,
      }}
    >
      <Card sx={{ width: '100%', maxWidth: 440 }}>
        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>
            {initialized && superAdminOnly ? 'Super Admin Sign In' : 'NetBill Pro'}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
            {initialized
              ? superAdminOnly
                ? 'Sign in with your Super Admin mobile number and password.'
                : 'Sign in with your registered mobile number and password.'
              : 'First-time setup: create the Super Admin account to initialize the billing platform.'}
          </Typography>

          {errorMsg && (
            <Alert severity="error" sx={{ mb: 2.5 }}>
              {errorMsg}
            </Alert>
          )}

          {initialized ? (
            <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <TextField
                label="Phone Number"
                placeholder="0300-1234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                fullWidth
                autoComplete="tel"
              />
              <TextField
                label="Password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                fullWidth
                autoComplete="current-password"
              />
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={loggingIn}
                fullWidth
              >
                {loggingIn ? 'Signing in...' : 'Sign In'}
              </Button>
            </form>
          ) : (
            <form onSubmit={handleSetupSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <TextField
                label="Super Admin Name"
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Mobile Number"
                placeholder="0300-0000000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Create Password (min 8 chars)"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                fullWidth
              />
              <FormControlLabel
                control={
                  <Checkbox
                    checked={seedDemoData}
                    onChange={(e) => setSeedDemoData(e.target.checked)}
                  />
                }
                label={
                  <Typography variant="body2">
                    Populate sample Pakistani ISP providers, areas, workers, and billing records
                  </Typography>
                }
              />
              <Button
                type="submit"
                variant="contained"
                size="large"
                disabled={settingUp}
                fullWidth
              >
                {settingUp ? 'Initializing Platform...' : 'Initialize Platform'}
              </Button>
            </form>
          )}

          {initialized && (
            <Box
              sx={{
                mt: 3,
                pt: 2,
                borderTop: '1px solid #E2E8F0',
                fontSize: '0.78rem',
                color: '#475569',
              }}
            >
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Customers do not log in — open your private payment link provided by your ISP.
              </Typography>
            </Box>
          )}
        </CardContent>
      </Card>
    </Box>
  );
};
