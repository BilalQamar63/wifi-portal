'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';

export function useNavigate() {
  const router = useRouter();
  return useCallback((href: string) => router.push(href), [router]);
}
