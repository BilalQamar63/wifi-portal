import type { ReactNode } from 'react';
import { RequireRole } from '../../App';

export default function ProviderLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <RequireRole role="PROVIDER_ADMIN">{children}</RequireRole>;
}
