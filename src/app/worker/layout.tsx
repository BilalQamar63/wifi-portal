import type { ReactNode } from 'react';
import { RequireRole } from '../../App';

export default function WorkerLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <RequireRole role="WORKER">{children}</RequireRole>;
}
