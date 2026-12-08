import React from 'react';
import { Box } from '@mui/material';

type StatusVariant =
  | 'PAID'
  | 'VERIFIED'
  | 'CONFIRMED'
  | 'ACTIVE'
  | 'PARTIAL'
  | 'PENDING'
  | 'PENDING_VERIFICATION'
  | 'OVERDUE'
  | 'REJECTED'
  | 'REVERSED'
  | 'INACTIVE'
  | 'SUSPENDED'
  | 'NO_INVOICE';

const STYLE_MAP: Record<
  StatusVariant,
  { label: string; color: string; bg: string; border: string }
> = {
  PAID: { label: 'Paid', color: '#15803D', bg: '#DCFCE7', border: '#BBF7D0' },
  VERIFIED: { label: 'Verified', color: '#15803D', bg: '#DCFCE7', border: '#BBF7D0' },
  CONFIRMED: { label: 'Confirmed', color: '#15803D', bg: '#DCFCE7', border: '#BBF7D0' },
  ACTIVE: { label: 'Active', color: '#15803D', bg: '#DCFCE7', border: '#BBF7D0' },
  PARTIAL: { label: 'Partial', color: '#B45309', bg: '#FEF3C7', border: '#FDE68A' },
  PENDING: { label: 'Pending', color: '#475569', bg: '#F1F5F9', border: '#E2E8F0' },
  PENDING_VERIFICATION: {
    label: 'Awaiting Verification',
    color: '#1D4ED8',
    bg: '#DBEAFE',
    border: '#BFDBFE',
  },
  OVERDUE: { label: 'Overdue', color: '#B91C1C', bg: '#FEE2E2', border: '#FECACA' },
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
      {cfg.label}
    </Box>
  );
};
