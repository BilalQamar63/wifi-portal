import React from 'react';
import {
  Alert,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  Typography,
} from '@mui/material';
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import type { TimelineInvoice } from './YearlyBillingTimeline';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { formatPkr } from '../../../lib/utils/money';
import {
  computeCustomerCycleDates,
  formatBillingDateRange,
  formatKarachiDate,
  formatKarachiDateTime,
  formatPeriodLabel,
} from '../../../lib/utils/timezone';

interface MonthInvoiceDetailDrawerProps {
  open: boolean;
  onClose: () => void;
  billingPeriod: string | null;
  invoice: TimelineInvoice | null;
  customer: {
    id: string;
    name: string;
    status: string;
    packageSpeed: string;
    monthlyPricePaisa: number;
    billingStartDate: string | Date;
    billingCycleAnchorDay: number;
    dueDay: number;
    graceDays?: number | null;
  };
  availableCreditPaisa: number;
  pendingPaymentsForPeriod: any[];
  onRecordPayment: (invoiceId: string) => void;
  onAllocateCredit: (invoiceId: string) => void;
  onAdjustInvoice: (invoice: TimelineInvoice) => void;
  onPrintInvoice: (invoice: TimelineInvoice) => void;
  onGenerateMonthInvoice: (billingPeriod: string) => void;
  onViewReceipt: (paymentId: string) => void;
}

export const MonthInvoiceDetailDrawer: React.FC<MonthInvoiceDetailDrawerProps> = ({
  open,
  onClose,
  billingPeriod,
  invoice,
  customer,
  availableCreditPaisa,
  pendingPaymentsForPeriod,
  onRecordPayment,
  onAllocateCredit,
  onAdjustInvoice,
  onPrintInvoice,
  onGenerateMonthInvoice,
  onViewReceipt,
}) => {
  if (!billingPeriod) return null;

  const previewCycle = !invoice
    ? computeCustomerCycleDates({
        billingPeriod,
        anchorDay: customer.billingCycleAnchorDay,
        billingStartDate: customer.billingStartDate,
        dueDay: customer.dueDay,
        graceDays: customer.graceDays,
      })
    : null;

  const isActiveCustomer = customer.status === 'ACTIVE';

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: { width: { xs: '100%', sm: 480 }, p: 0, backgroundColor: '#FFFFFF' },
        },
      }}
    >
      {/* Header */}
      <Box
        sx={{
          px: 3,
          py: 2.25,
          borderBottom: '1px solid #E2E8F0',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 1.5,
        }}
      >
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 700, color: '#0F172A' }}>
            {formatPeriodLabel(billingPeriod)}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
            {customer.name} ·{' '}
            {invoice
              ? `${invoice.invoiceNumber} · ${formatBillingDateRange(invoice.periodStartDate, invoice.periodEndDate, { includeYear: 'always' })}`
              : previewCycle
              ? `Cycle ${formatBillingDateRange(previewCycle.periodStartDate, previewCycle.periodEndDate, { includeYear: 'always' })}`
              : ''}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <StatusBadge status={invoice ? invoice.timelineStatus : 'NOT_GENERATED'} />
          <IconButton aria-label="Close month details" onClick={onClose} size="small">
            <CloseOutlinedIcon fontSize="small" />
          </IconButton>
        </Box>
      </Box>

      {/* Body */}
      <Box sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.5, overflowY: 'auto' }}>
        {pendingPaymentsForPeriod.length > 0 && (
          <Alert severity="info">
            {pendingPaymentsForPeriod.length} customer receipt submission(s) for this period are still{' '}
            <strong>Awaiting Verification</strong> and are excluded from verified paid amounts until approved.
          </Alert>
        )}

        {invoice ? (
          <>
            {/* Financial Breakdown */}
            <Box
              sx={{
                p: 2,
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Billing Cycle Period
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600, textAlign: 'right' }}>
                  {formatKarachiDate(invoice.periodStartDate)} – {formatKarachiDate(invoice.periodEndDate)}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Due Date
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {formatKarachiDate(invoice.dueDate)}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Package Snapshot
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {invoice.packageSpeedSnapshot}
                </Typography>
              </Box>

              <Divider />

              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Original Invoice Amount
                </Typography>
                <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                  {formatPkr(invoice.originalAmountPaisa)}
                </Typography>
              </Box>

              {invoice.adjustmentPaisa !== 0 && (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                  <Typography variant="body2" color="text.secondary">
                    Adjustment ({invoice.adjustmentReason || 'Manual adjustment'})
                  </Typography>
                  <Typography
                    variant="body2"
                    className="tabular-nums"
                    sx={{
                      fontWeight: 600,
                      color: invoice.adjustmentPaisa < 0 ? '#15803D' : '#B45309',
                    }}
                  >
                    {invoice.adjustmentPaisa > 0 ? '+' : ''}
                    {formatPkr(invoice.adjustmentPaisa)}
                  </Typography>
                </Box>
              )}

              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Net Amount Billed
                </Typography>
                <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                  {formatPkr(invoice.amountDuePaisa)}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" color="text.secondary">
                  Verified Amount Paid
                </Typography>
                <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700, color: '#15803D' }}>
                  {formatPkr(invoice.paidPaisa)}
                </Typography>
              </Box>

              <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A' }}>
                  Remaining Balance
                </Typography>
                <Typography
                  variant="subtitle1"
                  className="tabular-nums"
                  sx={{
                    fontWeight: 700,
                    color: invoice.remainingPaisa > 0 ? '#B91C1C' : '#15803D',
                  }}
                >
                  {formatPkr(invoice.remainingPaisa)}
                </Typography>
              </Box>
            </Box>

            {invoice.timelineStatus === 'UPCOMING' && (
              <Alert severity="info">
                This bill is scheduled for a future billing cycle and is categorized as Upcoming, not Overdue.
              </Alert>
            )}

            {invoice.isPrepaid && (
              <Alert severity="success">
                Paid in advance before the billing cycle start date.
              </Alert>
            )}

            {/* Action Buttons */}
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
              {invoice.status !== 'CANCELLED' && invoice.remainingPaisa > 0 && (
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<PaymentsOutlinedIcon />}
                  onClick={() => onRecordPayment(invoice.id)}
                >
                  Record Payment
                </Button>
              )}

              {invoice.status !== 'CANCELLED' &&
                invoice.remainingPaisa > 0 &&
                availableCreditPaisa > 0 && (
                  <Button
                    variant="outlined"
                    size="small"
                    startIcon={<AccountBalanceWalletOutlinedIcon />}
                    onClick={() => onAllocateCredit(invoice.id)}
                  >
                    Allocate Credit ({formatPkr(availableCreditPaisa)})
                  </Button>
                )}

              {invoice.status !== 'CANCELLED' && (
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<TuneOutlinedIcon />}
                  onClick={() => onAdjustInvoice(invoice)}
                >
                  Adjust / Cancel
                </Button>
              )}

              <Button
                variant="outlined"
                size="small"
                startIcon={<PrintOutlinedIcon />}
                onClick={() => onPrintInvoice(invoice)}
              >
                Print Invoice
              </Button>
            </Box>

            {/* Payment Allocation History */}
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1.25, color: '#0F172A' }}>
                Payment Allocation History ({invoice.allocations.length})
              </Typography>

              {invoice.allocations.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No verified payment allocations recorded for this invoice yet.
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {invoice.allocations.map((alloc: any) => (
                    <Box
                      key={alloc.id}
                      sx={{
                        p: 1.5,
                        borderRadius: '8px',
                        border: '1px solid #E2E8F0',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 1.5,
                      }}
                    >
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: '#0F172A' }}>
                          {alloc.paymentMethod}
                          {alloc.transactionReference ? ` · Ref: ${alloc.transactionReference}` : ''}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Allocated {formatKarachiDateTime(alloc.createdAt)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {alloc.collectedByWorkerName
                            ? `Collected by ${alloc.collectedByWorkerName}`
                            : alloc.verifiedByName
                            ? `Verified by ${alloc.verifiedByName}`
                            : 'Provider verified'}
                        </Typography>
                      </Box>

                      <Box sx={{ textAlign: 'right' }}>
                        <Typography
                          variant="body2"
                          className="tabular-nums"
                          sx={{ fontWeight: 700, color: '#15803D' }}
                        >
                          {formatPkr(alloc.allocatedAmountPaisa)}
                        </Typography>
                        {alloc.hasReceipt && (
                          <Button
                            size="small"
                            sx={{ mt: 0.5, px: 0.5, minWidth: 0 }}
                            startIcon={<ReceiptLongOutlinedIcon fontSize="small" />}
                            onClick={() => onViewReceipt(alloc.paymentId)}
                          >
                            Receipt
                          </Button>
                        )}
                      </Box>
                    </Box>
                  ))}
                </Box>
              )}
            </Box>
          </>
        ) : (
          /* NOT_GENERATED Month View */
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box
              sx={{
                p: 2,
                borderRadius: '10px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 600, color: '#0F172A' }}>
                No invoice has been generated for this billing period.
              </Typography>
              {previewCycle && (
                <>
                  <Typography variant="body2" color="text.secondary">
                    Scheduled Cycle: {formatKarachiDate(previewCycle.periodStartDate)} –{' '}
                    {formatKarachiDate(previewCycle.periodEndDate)}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    Expected Due Date: {formatKarachiDate(previewCycle.dueDate)}
                  </Typography>
                </>
              )}
              <Typography variant="body2" color="text.secondary">
                Current Package Rate: {customer.packageSpeed} ({formatPkr(customer.monthlyPricePaisa)})
              </Typography>
            </Box>

            {!isActiveCustomer && (
              <Alert severity="warning">
                This customer is currently {customer.status.toLowerCase()}. Reactivate the account before generating new bills.
              </Alert>
            )}

            <Button
              variant="contained"
              startIcon={<ReceiptOutlinedIcon />}
              disabled={!isActiveCustomer}
              onClick={() => onGenerateMonthInvoice(billingPeriod)}
            >
              Generate Bill Now
            </Button>
          </Box>
        )}
      </Box>
    </Drawer>
  );
};
