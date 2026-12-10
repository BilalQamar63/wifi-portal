import type { Metadata } from 'next';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter';
import { AppProviders } from './providers';
import '../index.css';

export const metadata: Metadata = {
  title: 'NetBill Pro — ISP & Cable Billing Platform',
  description:
    'Multi-provider ISP and Cable TV recurring billing, worker cash collection, payment screenshot verification, and settlement management system.',
  openGraph: {
    title: 'NetBill Pro — ISP & Cable Billing Platform',
    description:
      'Multi-provider ISP and Cable TV recurring billing, worker cash collection, payment screenshot verification, and settlement management system.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppRouterCacheProvider>
          <AppProviders>{children}</AppProviders>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
