import React from 'react';
import { Box, Card, CardContent, IconButton, Typography } from '@mui/material';
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined';
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PieChartOutlineIcon from '@mui/icons-material/PieChartOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlineOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import RemoveCircleOutlineIcon from '@mui/icons-material/RemoveCircleOutlineOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import type { TimelineStatus } from '../../../lib/billing/allocations';
import { formatPkr } from '../../../lib/utils/money';
import {
  addMonthsToBillingPeriod,
  computeCustomerCycleDates,
  formatBillingDateRange,
  formatPeriodLabel,
} from '../../../lib/utils/timezone';

export interface TimelineInvoice {
  id: string;
  invoiceNumber: string;
  billingPeriod: string;
  periodStartDate: string | Date;
  periodEndDate: string | Date;
  packageSpeedSnapshot: string;
  monthlyPricePaisa: number;
  originalAmountPaisa: number;
  adjustmentPaisa: number;
  adjustmentReason: string;
  amountDuePaisa: number;
  paidPaisa: number;
  remainingPaisa: number;
  dueDate: string | Date;
  status: string;
  timelineStatus: TimelineStatus;
  isPrepaid: boolean;
  allocations: any[];
}

interface YearlyBillingTimelineProps {
  invoices: TimelineInvoice[];
  startPeriod: string;
  minimumStartPeriod: string;
  onShiftWindow: (months: number) => void;
  onSelectMonth: (billingPeriod: string, invoice: TimelineInvoice | null) => void;
  billingStartDate: string | Date;
  billingCycleAnchorDay: number;
  dueDay: number;
  graceDays?: number | null;
  pendingPeriods?: Set<string>;
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const STATUS_META: Record<
  TimelineStatus,
  {
    label: string;
    color: string;
    bg: string;
    borderColor: string;
    hoverBorder: string;
    icon: React.ReactNode;
  }
> = {
  PAID: {
    label: 'Paid',
    color: '#15803D',
    bg: '#F0FDF4',
    borderColor: '#BBF7D0',
    hoverBorder: '#16A34A',
    icon: <CheckCircleIcon sx={{ fontSize: 18, color: '#16A34A' }} />,
  },
  PARTIALLY_PAID: {
    label: 'Partially Paid',
    color: '#B45309',
    bg: '#FFFBEB',
    borderColor: '#FDE68A',
    hoverBorder: '#D97706',
    icon: <PieChartOutlineIcon sx={{ fontSize: 18, color: '#D97706' }} />,
  },
  UNPAID: {
    label: 'Unpaid',
    color: '#B91C1C',
    bg: '#FEF2F2',
    borderColor: '#FECACA',
    hoverBorder: '#DC2626',
    icon: <ErrorOutlineIcon sx={{ fontSize: 18, color: '#DC2626' }} />,
  },
  OVERDUE: {
    label: 'Overdue',
    color: '#991B1B',
    bg: '#FEF2F2',
    borderColor: '#FCA5A5',
    hoverBorder: '#B91C1C',
    icon: <ErrorOutlineIcon sx={{ fontSize: 18, color: '#B91C1C' }} />,
  },
  UPCOMING: {
    label: 'Upcoming',
    color: '#475569',
    bg: '#F8FAFC',
    borderColor: '#CBD5E1',
    hoverBorder: '#64748B',
    icon: <ScheduleOutlinedIcon sx={{ fontSize: 18, color: '#64748B' }} />,
  },
  NOT_GENERATED: {
    label: 'Not Generated',
    color: '#64748B',
    bg: '#FFFFFF',
    borderColor: '#E2E8F0',
    hoverBorder: '#94A3B8',
    icon: <RemoveCircleOutlineIcon sx={{ fontSize: 18, color: '#94A3B8' }} />,
  },
  CANCELLED: {
    label: 'Cancelled',
    color: '#64748B',
    bg: '#F8FAFC',
    borderColor: '#E2E8F0',
    hoverBorder: '#94A3B8',
    icon: <BlockOutlinedIcon sx={{ fontSize: 18, color: '#94A3B8' }} />,
  },
};

export const YearlyBillingTimeline: React.FC<YearlyBillingTimelineProps> = ({
  invoices,
  startPeriod,
  minimumStartPeriod,
  onShiftWindow,
  onSelectMonth,
  billingStartDate,
  billingCycleAnchorDay,
  dueDay,
  graceDays,
  pendingPeriods,
}) => {
  // Each invoice belongs to its billing period start month (YYYY-MM), preventing duplicate cross-month rendering.
  const invoiceByPeriod = new Map<string, TimelineInvoice>();
  for (const inv of invoices) {
    const existing = invoiceByPeriod.get(inv.billingPeriod);
    if (!existing || (existing.status === 'CANCELLED' && inv.status !== 'CANCELLED')) {
      invoiceByPeriod.set(inv.billingPeriod, inv);
    }
  }
  const endPeriod = addMonthsToBillingPeriod(startPeriod, 12);
  const timelinePeriods = Array.from({ length: 13 }, (_, offset) =>
    addMonthsToBillingPeriod(startPeriod, offset)
  );

  return (
    <Card sx={{ mb: 3 }} data-testid="yearly-billing-timeline">
      <CardContent sx={{ p: { xs: 2, sm: 2.5 } }}>
        <Box
          sx={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: { xs: 'flex-start', sm: 'center' },
            flexDirection: { xs: 'column', sm: 'row' },
            gap: 1.5,
            mb: 2,
          }}
        >
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#0F172A' }}>
              Billing & Payment Timeline
            </Typography>
            <Typography variant="caption" color="text.secondary">
              Cycle Day {billingCycleAnchorDay} · Click any month card to inspect dates, allocations, receipts, or record a payment.
            </Typography>
          </Box>

          <Box
            aria-label="Billing period range"
            sx={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 0.75,
              px: 0.5,
              borderRadius: '8px',
              backgroundColor: '#F1F5F9',
              border: '1px solid #E2E8F0',
            }}
          >
            <IconButton
              aria-label="Previous 12-month billing window"
              size="small"
              disabled={startPeriod <= minimumStartPeriod}
              onClick={() => onShiftWindow(-12)}
            >
              <ChevronLeftOutlinedIcon fontSize="small" />
            </IconButton>
            <Typography variant="caption" sx={{ minWidth: 150, textAlign: 'center', fontWeight: 700 }}>
              {formatPeriodLabel(startPeriod)} – {formatPeriodLabel(endPeriod)}
            </Typography>
            <IconButton
              aria-label="Next 12-month billing window"
              size="small"
              onClick={() => onShiftWindow(12)}
            >
              <ChevronRightOutlinedIcon fontSize="small" />
            </IconButton>
          </Box>
        </Box>

        {/* Read-only Status Legend */}
        <Box
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 2,
            pb: 2,
            mb: 2,
            borderBottom: '1px solid #E2E8F0',
          }}
        >
          {(Object.keys(STATUS_META) as TimelineStatus[]).map((statusKey) => {
            const meta = STATUS_META[statusKey];
            return (
              <Box
                key={statusKey}
                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.65 }}
              >
                {meta.icon}
                <Typography variant="caption" sx={{ color: '#475569', fontWeight: 500 }}>
                  {meta.label}
                </Typography>
              </Box>
            );
          })}
        </Box>

        {/* 13-month Dec-to-Dec billing window */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: 'repeat(1, 1fr)',
              sm: 'repeat(2, 1fr)',
              md: 'repeat(3, 1fr)',
              lg: 'repeat(4, 1fr)',
            },
            gap: 1.5,
          }}
        >
          {timelinePeriods.map((period) => {
            const [yearText, monthText] = period.split('-');
            const year = Number(yearText);
            const monthName = MONTH_NAMES[Number(monthText) - 1];
            const inv = invoiceByPeriod.get(period) || null;
            const status: TimelineStatus = inv ? inv.timelineStatus : 'NOT_GENERATED';
            const meta = STATUS_META[status];
            const hasPendingVerification = pendingPeriods?.has(period) ?? false;

            const previewCycle = !inv
              ? computeCustomerCycleDates({
                  billingPeriod: period,
                  anchorDay: billingCycleAnchorDay,
                  billingStartDate,
                  dueDay,
                  graceDays,
                })
              : null;

            const rangeLabel = inv
              ? formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)
              : previewCycle
              ? formatBillingDateRange(previewCycle.periodStartDate, previewCycle.periodEndDate)
              : '';

            return (
              <Box
                key={period}
                component="button"
                type="button"
                aria-label={`${monthName} ${year} — ${meta.label}`}
                data-testid={`timeline-card-${period}`}
                onClick={() => onSelectMonth(period, inv)}
                sx={{
                  textAlign: 'left',
                  width: '100%',
                  p: 1.75,
                  borderRadius: '10px',
                  backgroundColor: meta.bg,
                  border: `1px solid ${meta.borderColor}`,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 1.25,
                  transition: 'border-color 150ms ease, transform 150ms ease, background-color 150ms ease',
                  '&:hover': {
                    borderColor: meta.hoverBorder,
                    transform: 'translateY(-1px)',
                  },
                  '&:focus-visible': {
                    outline: '2px solid #0F766E',
                    outlineOffset: '2px',
                  },
                }}
              >
                <Box>
                  <Box
                    sx={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 1,
                      mb: 0.4,
                    }}
                  >
                    <Typography
                      variant="subtitle2"
                      sx={{ fontWeight: 700, color: '#0F172A', whiteSpace: 'nowrap' }}
                    >
                      {monthName.slice(0, 3)} {year}
                    </Typography>
                    <Box
                      sx={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 0.5,
                        color: meta.color,
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {meta.icon}
                      <span>{inv?.isPrepaid ? 'Prepaid' : meta.label}</span>
                    </Box>
                  </Box>

                  <Typography
                    variant="caption"
                    sx={{
                      display: 'block',
                      color: '#64748B',
                      fontSize: '0.75rem',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {rangeLabel}
                    {inv?.isPrepaid ? ' · Paid in advance' : ''}
                  </Typography>
                </Box>

                {inv ? (
                  <Box
                    sx={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: 0.75,
                      pt: 1,
                      borderTop: '1px solid rgba(15, 23, 42, 0.08)',
                    }}
                  >
                    <Box>
                      <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontSize: '0.6875rem' }}>
                        Billed
                      </Typography>
                      <Typography
                        variant="caption"
                        className="tabular-nums"
                        sx={{ fontWeight: 600, color: '#0F172A', fontSize: '0.75rem' }}
                      >
                        {formatPkr(inv.amountDuePaisa)}
                      </Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontSize: '0.6875rem' }}>
                        Paid
                      </Typography>
                      <Typography
                        variant="caption"
                        className="tabular-nums"
                        sx={{ fontWeight: 600, color: '#15803D', fontSize: '0.75rem' }}
                      >
                        {formatPkr(inv.paidPaisa)}
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: 'right' }}>
                      <Typography variant="caption" sx={{ display: 'block', color: '#64748B', fontSize: '0.6875rem' }}>
                        Balance
                      </Typography>
                      <Typography
                        variant="caption"
                        className="tabular-nums"
                        sx={{
                          fontWeight: 700,
                          color: inv.remainingPaisa > 0 ? '#B91C1C' : '#0F172A',
                          fontSize: '0.75rem',
                        }}
                      >
                        {formatPkr(inv.remainingPaisa)}
                      </Typography>
                    </Box>
                  </Box>
                ) : (
                  <Box
                    sx={{
                      pt: 1,
                      borderTop: '1px solid rgba(15, 23, 42, 0.06)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <Typography variant="caption" sx={{ color: '#94A3B8', fontSize: '0.75rem' }}>
                      No bill issued
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#0F766E', fontWeight: 600, fontSize: '0.75rem' }}>
                      Inspect
                    </Typography>
                  </Box>
                )}

                {hasPendingVerification && (
                  <Typography
                    variant="caption"
                    sx={{
                      color: '#1D4ED8',
                      fontWeight: 600,
                      fontSize: '0.7rem',
                    }}
                  >
                    Pending screenshot awaiting verification
                  </Typography>
                )}
              </Box>
            );
          })}
        </Box>
      </CardContent>
    </Card>
  );
};
