import React from 'react';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import { AppShell, type NavItem } from '../../components/layout/AppShell';

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', path: '/superadmin', icon: <DashboardOutlinedIcon /> },
  { label: 'Providers', path: '/superadmin/providers', icon: <BusinessOutlinedIcon /> },
  { label: 'Settlements', path: '/superadmin/settlements', icon: <AccountBalanceWalletOutlinedIcon /> },
  { label: 'Audit Logs', path: '/superadmin/audit-logs', icon: <HistoryOutlinedIcon /> },
];

export const SuperAdminShell: React.FC<{
  title: string;
  breadcrumbs?: string[];
  children: React.ReactNode;
}> = ({ title, breadcrumbs, children }) => (
  <AppShell title={title} breadcrumbs={breadcrumbs} navItems={NAV_ITEMS}>
    {children}
  </AppShell>
);
