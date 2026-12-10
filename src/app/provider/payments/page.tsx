'use client';

import { Suspense } from 'react';
import { ProviderPaymentsPage } from '../../../features/provider/ProviderPaymentsPage';

export default function ProviderPayments() {
  return (
    <Suspense fallback={null}>
      <ProviderPaymentsPage />
    </Suspense>
  );
}
