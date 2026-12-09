import React from 'react';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import AccountBalanceOutlinedIcon from '@mui/icons-material/AccountBalanceOutlined';
import { AppShell, type NavItem } from '../../components/layout/AppShell';

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', path: '/provider', icon: <DashboardOutlinedIcon /> },
  { label: 'Areas', path: '/provider/areas', icon: <MapOutlinedIcon /> },
  { label: 'Workers', path: '/provider/workers', icon: <BadgeOutlinedIcon /> },
  { label: 'Customers', path: '/provider/customers', icon: <PeopleOutlinedIcon /> },
  // { label: 'Monthly Bills', path: '/provider/invoices', icon: <ReceiptOutlinedIcon /> },
  { label: 'Payments', path: '/provider/payments', icon: <VerifiedOutlinedIcon /> },
  { label: 'Cash Handovers', path: '/provider/handovers', icon: <PaymentsOutlinedIcon /> },
  { label: 'Reports', path: '/provider/reports', icon: <AssessmentOutlinedIcon /> },
  { label: 'Settlements', path: '/provider/settlements', icon: <AccountBalanceOutlinedIcon /> },
];

export const ProviderShell: React.FC<{
  title: string;
  breadcrumbs?: string[];
  children: React.ReactNode;
}> = ({ title, breadcrumbs, children }) => (
  <AppShell title={title} breadcrumbs={breadcrumbs} navItems={NAV_ITEMS}>
    {children}
  </AppShell>
);
