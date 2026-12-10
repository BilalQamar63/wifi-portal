import type { ReactNode } from 'react';
import { RequireRole } from '../../App';

export default function SuperAdminLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <RequireRole role="SUPER_ADMIN">{children}</RequireRole>;
}
