import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type UserRole = 'SUPER_ADMIN' | 'PROVIDER_ADMIN' | 'WORKER';

export interface AuthUser {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  providerId: string | null;
  providerName: string | null;
  providerLogo?: string | null;
  workerId: string | null;
}

interface AuthState {
  user: AuthUser | null;
  initialized: boolean | null;
}

const initialState: AuthState = {
  user: null,
  initialized: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setAuthState(
      state,
      action: PayloadAction<{ user: AuthUser | null; initialized: boolean }>
    ) {
      state.user = action.payload.user;
      state.initialized = action.payload.initialized;
    },
    setUser(state, action: PayloadAction<AuthUser | null>) {
      state.user = action.payload;
    },
    clearAuth(state) {
      state.user = null;
    },
  },
});

export const { setAuthState, setUser, clearAuth } = authSlice.actions;
export default authSlice.reducer;
