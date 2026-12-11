import React from 'react';
import { Box } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import PieChartOutlineIcon from '@mui/icons-material/PieChartOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlineOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';

type StatusVariant =
  | 'PAID'
  | 'VERIFIED'
  | 'CONFIRMED'
  | 'ACTIVE'
  | 'PARTIAL'
  | 'PARTIALLY_PAID'
  | 'PENDING'
  | 'UNPAID'
  | 'UPCOMING'
  | 'NOT_GENERATED'
  | 'CANCELLED'
  | 'PENDING_VERIFICATION'
  | 'SUBMITTED'
  | 'OVERDUE'
  | 'REJECTED'
  | 'REVERSED'
  | 'INACTIVE'
  | 'SUSPENDED'
  | 'NO_INVOICE';

const STYLE_MAP: Record<
  StatusVariant,
  { label: string; color: string; bg: string; border: string; icon?: React.ReactNode }
> = {
  PAID: {
    label: 'Paid',
    color: '#15803D',
    bg: '#DCFCE7',
    border: '#BBF7D0',
    icon: <CheckCircleOutlineIcon sx={{ fontSize: 14 }} />,
  },
  VERIFIED: {
    label: 'Verified',
    color: '#15803D',
    bg: '#DCFCE7',
    border: '#BBF7D0',
    icon: <CheckCircleOutlineIcon sx={{ fontSize: 14 }} />,
  },
  CONFIRMED: {
    label: 'Confirmed',
    color: '#15803D',
    bg: '#DCFCE7',
    border: '#BBF7D0',
    icon: <CheckCircleOutlineIcon sx={{ fontSize: 14 }} />,
  },
  ACTIVE: { label: 'Active', color: '#15803D', bg: '#DCFCE7', border: '#BBF7D0' },
  PARTIAL: {
    label: 'Partial',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#FDE68A',
    icon: <PieChartOutlineIcon sx={{ fontSize: 14 }} />,
  },
  PARTIALLY_PAID: {
    label: 'Partially Paid',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#FDE68A',
    icon: <PieChartOutlineIcon sx={{ fontSize: 14 }} />,
  },
  PENDING: { label: 'Pending', color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' },
  UNPAID: {
    label: 'Unpaid',
    color: '#B91C1C',
    bg: '#FEE2E2',
    border: '#FECACA',
    icon: <ErrorOutlineIcon sx={{ fontSize: 14 }} />,
  },
  UPCOMING: {
    label: 'Upcoming',
    color: '#475569',
    bg: '#F1F5F9',
    border: '#CBD5E1',
    icon: <ScheduleOutlinedIcon sx={{ fontSize: 14 }} />,
  },
  NOT_GENERATED: {
    label: 'Not Generated',
    color: '#64748B',
    bg: '#F8FAFC',
    border: '#E2E8F0',
    icon: <RemoveCircleOutlineIcon sx={{ fontSize: 14 }} />,
  },
  CANCELLED: {
    label: 'Cancelled',
    color: '#64748B',
    bg: '#F1F5F9',
    border: '#CBD5E1',
    icon: <BlockOutlinedIcon sx={{ fontSize: 14 }} />,
  },
  PENDING_VERIFICATION: {
    label: 'Verification Pending',
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: '#BFDBFE',
    icon: <ScheduleOutlinedIcon sx={{ fontSize: 14 }} />,
  },
  SUBMITTED: {
    label: 'Submitted',
    color: '#475569',
    bg: '#F1F5F9',
    border: '#CBD5E1',
  },
  OVERDUE: {
    label: 'Overdue',
    color: '#B91C1C',
    bg: '#FEE2E2',
    border: '#FECACA',
    icon: <ErrorOutlineIcon sx={{ fontSize: 14 }} />,
  },
  REJECTED: { label: 'Rejected', color: '#B91C1C', bg: '#FEE2E2', border: '#FECACA' },
  REVERSED: { label: 'Reversed', color: '#64748B', bg: '#F1F5F9', border: '#CBD5E1' },
  INACTIVE: { label: 'Inactive', color: '#64748B', bg: '#F1F5F9', border: '#E2E8F0' },
  SUSPENDED: { label: 'Suspended', color: '#B91C1C', bg: '#FEE2E2', border: '#FECACA' },
  NO_INVOICE: { label: 'No Bill', color: '#64748B', bg: '#F8FAFC', border: '#E2E8F0' },
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const cfg = STYLE_MAP[status as StatusVariant] || {
    label: status,
    color: '#475569',
    bg: '#F1F5F9',
    border: '#E2E8F0',
  };

  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.5,
        px: 1,
        py: 0.35,
        borderRadius: '6px',
        fontSize: '0.75rem',
        fontWeight: 600,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        color: cfg.color,
        backgroundColor: cfg.bg,
        border: `1px solid ${cfg.border}`,
      }}
    >
      {cfg.icon}
      {cfg.label}
    </Box>
  );
};

