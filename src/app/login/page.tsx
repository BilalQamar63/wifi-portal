'use client';

import { LoginRoute } from '../../App';
import { LoginPage } from '../../features/auth/LoginPage';

export default function Login() {
  return (
    <LoginRoute>
      <LoginPage />
    </LoginRoute>
  );
}
