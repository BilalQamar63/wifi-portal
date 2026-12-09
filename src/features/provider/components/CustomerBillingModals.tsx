import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import PrintOutlinedIcon from '@mui/icons-material/PrintOutlined';
import type { TimelineInvoice } from './YearlyBillingTimeline';
import { planCreditAllocation } from '../../../lib/billing/allocations';
import { formatPkr } from '../../../lib/utils/money';
import {
  addMonthsToBillingPeriod,
  computeCustomerCycleDates,
  formatBillingDateRange,
  formatKarachiDate,
  formatKarachiDateTime,
  formatPeriodLabel,
  getCurrentBillingPeriod,
  getKarachiDateParts,
} from '../../../lib/utils/timezone';
import {
  useAdjustCustomerInvoiceMutation,
  useAllocateCustomerCreditMutation,
  useGenerateCustomerInvoiceMutation,
} from '../../../store/api/billingApi';

export const AllocateCreditDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  customerId: string;
  availableCreditPaisa: number;
  invoices: TimelineInvoice[];
  preselectedInvoiceId?: string | null;
}> = ({ open, onClose, customerId, availableCreditPaisa, invoices, preselectedInvoiceId }) => {
  const [allocateCredit, { isLoading }] = useAllocateCustomerCreditMutation();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [err, setErr] = useState('');

  const openInvoices = useMemo(
    () =>
      invoices
        .filter((i) => i.status !== 'CANCELLED' && i.remainingPaisa > 0)
        .sort((a, b) => a.billingPeriod.localeCompare(b.billingPeriod)),
    [invoices]
  );

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (preselectedInvoiceId && openInvoices.some((i) => i.id === preselectedInvoiceId)) {
      setSelectedIds([preselectedInvoiceId]);
    } else {
      setSelectedIds(openInvoices.map((i) => i.id));
    }
  }, [open, preselectedInvoiceId, openInvoices]);

  const preview = useMemo(
    () =>
      planCreditAllocation({
        availableCreditPaisa,
        invoices: openInvoices.map((inv) => ({
          id: inv.id,
          billingPeriod: inv.billingPeriod,
          amountDuePaisa: inv.amountDuePaisa,
          allocatedPaisa: inv.paidPaisa,
          dueDate: new Date(inv.dueDate),
          status: inv.status as any,
        })),
        selectedInvoiceIds: selectedIds.length > 0 ? selectedIds : null,
      }),
    [availableCreditPaisa, openInvoices, selectedIds]
  );

  const handleConfirm = async () => {
    setErr('');
    try {
      await allocateCredit({
        customerId,
        selectedInvoiceIds: selectedIds.length > 0 ? selectedIds : undefined,
      }).unwrap();
      onClose();
    } catch (error: any) {
      setErr(error?.data?.error || 'Failed to allocate credit');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Allocate Available Customer Credit</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
        {err && <Alert severity="error">{err}</Alert>}
        <Alert severity="info">
          Available verified credit balance: <strong>{formatPkr(availableCreditPaisa)}</strong>
        </Alert>

        {openInvoices.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            There are no open unpaid or upcoming invoices to apply credit toward yet.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {openInvoices.map((inv) => (
              <Box
                key={inv.id}
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  border: '1px solid #E2E8F0',
                  borderRadius: '8px',
                  px: 1.5,
                  py: 0.5,
                }}
              >
                <FormControlLabel
                  control={
                    <Checkbox
                      size="small"
                      checked={selectedIds.includes(inv.id)}
                      onChange={() =>
                        setSelectedIds((prev) =>
                          prev.includes(inv.id) ? prev.filter((x) => x !== inv.id) : [...prev, inv.id]
                        )
                      }
                    />
                  }
                  label={`${formatPeriodLabel(inv.billingPeriod)} (${formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)})`}
                />
                <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                  {formatPkr(inv.remainingPaisa)}
                </Typography>
              </Box>
            ))}
          </Box>
        )}

        {preview.allocations.length > 0 && (
          <Box sx={{ p: 1.5, borderRadius: '8px', backgroundColor: '#F0FDF4', border: '1px solid #BBF7D0' }}>
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#15803D', display: 'block', mb: 0.5 }}>
              Credit Application Preview
            </Typography>
            {preview.allocations.map((a) => (
              <Box key={a.invoiceId} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="caption">
                  {formatPeriodLabel(a.billingPeriod)} → {a.newStatus}
                </Typography>
                <Typography variant="caption" className="tabular-nums" sx={{ fontWeight: 700 }}>
                  {formatPkr(a.allocatedAmountPaisa)}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          disabled={isLoading || preview.allocations.length === 0}
          onClick={handleConfirm}
        >
          {isLoading ? 'Allocating...' : 'Apply Credit'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

function getCycleStartDate(billingPeriod: string, anchorDay: number): string {
  const [yearText, monthText] = billingPeriod.split('-');
  const year = Number(yearText);
  const month = Number(monthText);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.max(1, Math.min(anchorDay, lastDay));
  return `${yearText}-${monthText}-${String(day).padStart(2, '0')}`;
}

function dateInputValue(value: string | Date): string {
  return getKarachiDateParts(typeof value === 'string' ? new Date(value) : value).isoDate;
}

function nextCalendarDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

function lastDateOfBillingPeriod(billingPeriod: string): string {
  const [year, month] = billingPeriod.split('-').map(Number);
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function minimumCycleStartDate(
  billingPeriod: string,
  invoices: TimelineInvoice[],
  billingStartDate: string | Date
): string {
  let minimumDate = dateInputValue(billingStartDate);
  for (const invoice of invoices) {
    if (invoice.billingPeriod >= billingPeriod || invoice.status === 'CANCELLED') continue;
    const afterInvoiceEnd = nextCalendarDate(dateInputValue(invoice.periodEndDate));
    if (afterInvoiceEnd > minimumDate) minimumDate = afterInvoiceEnd;
  }
  return minimumDate;
}

function defaultCycleStartDate(
  billingPeriod: string,
  anchorDay: number,
  invoices: TimelineInvoice[],
  billingStartDate: string | Date
): string {
  const defaultDate = getCycleStartDate(billingPeriod, anchorDay);
  const minimumDate = minimumCycleStartDate(billingPeriod, invoices, billingStartDate);
  return minimumDate.slice(0, 7) === billingPeriod && defaultDate < minimumDate
    ? minimumDate
    : defaultDate;
}

export const GenerateCustomerInvoiceDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  initialBillingPeriod?: string | null;
  invoices: TimelineInvoice[];
  customerId: string;
  customerName: string;
  billingCycleAnchorDay: number;
  billingStartDate: string | Date;
  dueDay: number;
  graceDays?: number | null;
}> = ({
  open,
  onClose,
  initialBillingPeriod,
  invoices,
  customerId,
  customerName,
  billingCycleAnchorDay,
  billingStartDate,
  dueDay,
  graceDays,
}) => {
  const [generateInvoice, { isLoading }] = useGenerateCustomerInvoiceMutation();
  const [mode, setMode] = useState<'SINGLE' | 'AHEAD'>('SINGLE');
  const [billingPeriod, setBillingPeriod] = useState(getCurrentBillingPeriod());
  const [cycleStartDate, setCycleStartDate] = useState('');
  const [monthsAhead, setMonthsAhead] = useState('1');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      const period = initialBillingPeriod || getCurrentBillingPeriod();
      setErr('');
      setMode('SINGLE');
      setBillingPeriod(period);
      setCycleStartDate(
        defaultCycleStartDate(period, billingCycleAnchorDay, invoices, billingStartDate)
      );
      setMonthsAhead('1');
    }
  }, [open, initialBillingPeriod, billingCycleAnchorDay, invoices, billingStartDate]);

  const periodOptions = useMemo(() => {
    const cur = getCurrentBillingPeriod();
    const list: string[] = [];
    for (let i = -3; i <= 6; i++) {
      list.push(addMonthsToBillingPeriod(cur, i));
    }
    return list;
  }, []);
  const selectablePeriods = useMemo(
    () => Array.from(new Set([...periodOptions, billingPeriod])).sort(),
    [periodOptions, billingPeriod]
  );
  const minimumStartDate = minimumCycleStartDate(billingPeriod, invoices, billingStartDate);
  const maximumStartDate = lastDateOfBillingPeriod(billingPeriod);
  const cycleStartDateIsValid =
    cycleStartDate >= minimumStartDate &&
    cycleStartDate <= maximumStartDate &&
    cycleStartDate.slice(0, 7) === billingPeriod;

  const cyclePreview = useMemo(() => {
    try {
      return computeCustomerCycleDates({
        billingPeriod,
        anchorDay: Number(cycleStartDate.slice(-2)) || billingCycleAnchorDay,
        billingStartDate: cycleStartDate || billingStartDate,
        dueDay,
        graceDays,
      });
    } catch {
      return null;
    }
  }, [billingPeriod, billingCycleAnchorDay, billingStartDate, cycleStartDate, dueDay, graceDays]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await generateInvoice(
        mode === 'SINGLE'
          ? { customerId, billingPeriod, cycleStartDate }
          : { customerId, monthsAhead: Number(monthsAhead), cycleStartDate }
      ).unwrap();
      onClose();
    } catch (error: any) {
      setErr(error?.data?.error || 'Failed to generate invoice');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <form onSubmit={handleSubmit}>
        <DialogTitle>Generate Invoice — {customerName}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <TextField
            select
            label="Generation Mode"
            value={mode}
            onChange={(e) => {
              const nextMode = e.target.value as 'SINGLE' | 'AHEAD';
              setMode(nextMode);
              if (nextMode === 'AHEAD') {
                const currentPeriod = getCurrentBillingPeriod();
                const selectedDay = Number(cycleStartDate.slice(-2)) || billingCycleAnchorDay;
                setBillingPeriod(currentPeriod);
                setCycleStartDate(
                  defaultCycleStartDate(
                    currentPeriod,
                    selectedDay,
                    invoices,
                    billingStartDate
                  )
                );
              }
            }}
            fullWidth
          >
            <MenuItem value="SINGLE">Specific Billing Period</MenuItem>
            <MenuItem value="AHEAD">Current + Upcoming Months (Advance Billing)</MenuItem>
          </TextField>

          <TextField
            type="date"
            label="Recurring Cycle Start Date"
            value={cycleStartDate}
            onChange={(e) => {
              const selectedDate = e.target.value;
              if (!selectedDate) return;
              if (selectedDate < minimumStartDate || selectedDate > maximumStartDate) return;
              setCycleStartDate(selectedDate);
              setBillingPeriod(selectedDate.slice(0, 7));
              if (
                mode === 'AHEAD' &&
                selectedDate.slice(0, 7) !== getCurrentBillingPeriod()
              ) {
                setMode('SINGLE');
              }
            }}
            required
            fullWidth
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: minimumStartDate, max: maximumStartDate },
            }}
          />
          <Typography variant="caption" color="text.secondary">
            This updates the recurring billing day for newly generated bills. Existing invoices keep their dates.
          </Typography>
          {!cycleStartDateIsValid && (
            <Alert severity="warning">
              Choose a start date in this billing period, after the customer’s previous billing cycle ends.
            </Alert>
          )}

          {mode === 'SINGLE' ? (
            <>
              <TextField
                select
                label="Billing Period"
                value={billingPeriod}
                onChange={(e) => {
                  const period = e.target.value;
                  const selectedDay = Number(cycleStartDate.slice(-2)) || billingCycleAnchorDay;
                  setBillingPeriod(period);
                  setCycleStartDate(
                    defaultCycleStartDate(period, selectedDay, invoices, billingStartDate)
                  );
                }}
                fullWidth
              >
                {selectablePeriods.map((p) => (
                  <MenuItem key={p} value={p}>
                    {formatPeriodLabel(p)} ({p})
                  </MenuItem>
                ))}
              </TextField>
              {cyclePreview && (
                <Typography variant="caption" color="text.secondary">
                  Cycle dates: <strong>{formatBillingDateRange(cyclePreview.periodStartDate, cyclePreview.periodEndDate, { includeYear: 'always' })}</strong> · Due {formatKarachiDate(cyclePreview.dueDate)}
                </Typography>
              )}
            </>
          ) : (
            <TextField
              select
              label="Months Ahead to Generate"
              value={monthsAhead}
              onChange={(e) => setMonthsAhead(e.target.value)}
              fullWidth
            >
              {[1, 2, 3, 6].map((n) => (
                <MenuItem key={n} value={String(n)}>
                  Current + Next {n} Month{n > 1 ? 's' : ''}
                </MenuItem>
              ))}
            </TextField>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            type="submit"
            variant="contained"
            disabled={isLoading || !cycleStartDateIsValid}
          >
            {isLoading ? 'Generating...' : 'Generate Invoice'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export const AdjustInvoiceDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  invoice: TimelineInvoice | null;
}> = ({ open, onClose, invoice }) => {
  const [adjustInvoice, { isLoading }] = useAdjustCustomerInvoiceMutation();
  const [action, setAction] = useState<'ADJUST' | 'CANCEL'>('ADJUST');
  const [adjustmentPkr, setAdjustmentPkr] = useState('0');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open && invoice) {
      setAction('ADJUST');
      setAdjustmentPkr(String(invoice.adjustmentPaisa / 100));
      setReason(invoice.adjustmentReason || '');
      setErr('');
    }
  }, [open, invoice]);

  if (!invoice) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await adjustInvoice({
        invoiceId: invoice.id,
        action,
        adjustmentPkr: action === 'ADJUST' ? Number(adjustmentPkr) : undefined,
        reason,
      }).unwrap();
      onClose();
    } catch (error: any) {
      setErr(error?.data?.error || 'Failed to update invoice');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <form onSubmit={handleSubmit}>
        <DialogTitle>Adjust or Cancel Invoice</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}
          <Typography variant="body2" color="text.secondary">
            {invoice.invoiceNumber} · {formatPeriodLabel(invoice.billingPeriod)} (Original:{' '}
            {formatPkr(invoice.originalAmountPaisa)})
          </Typography>

          <TextField
            select
            label="Action"
            value={action}
            onChange={(e) => setAction(e.target.value as 'ADJUST' | 'CANCEL')}
            fullWidth
          >
            <MenuItem value="ADJUST">Apply Discount / Surcharge Adjustment</MenuItem>
            <MenuItem value="CANCEL" disabled={invoice.paidPaisa > 0}>
              Cancel Invoice {invoice.paidPaisa > 0 ? '(Disabled: has payments)' : ''}
            </MenuItem>
          </TextField>

          {action === 'ADJUST' && (
            <TextField
              label="Adjustment Amount (PKR, negative for discount)"
              type="number"
              value={adjustmentPkr}
              onChange={(e) => setAdjustmentPkr(e.target.value)}
              helperText={`New Net Amount: ${formatPkr(
                Math.max(0, invoice.originalAmountPaisa + Math.round((Number(adjustmentPkr) || 0) * 100))
              )}`}
              required
              fullWidth
            />
          )}

          <TextField
            label="Audit Reason (required)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required
            multiline
            rows={2}
            fullWidth
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose}>Close</Button>
          <Button
            type="submit"
            variant="contained"
            color={action === 'CANCEL' ? 'error' : 'primary'}
            disabled={isLoading}
          >
            {isLoading ? 'Saving...' : action === 'CANCEL' ? 'Cancel Invoice' : 'Save Adjustment'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export const PrintableInvoiceDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  invoice: TimelineInvoice | null;
  customer: {
    name: string;
    phone: string;
    address: string;
    areaName: string;
  };
}> = ({ open, onClose, invoice, customer }) => {
  if (!invoice) return null;

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>Printable Statement — {invoice.invoiceNumber}</span>
        <Button
          variant="contained"
          size="small"
          startIcon={<PrintOutlinedIcon />}
          onClick={() => window.print()}
        >
          Print
        </Button>
      </DialogTitle>
      <DialogContent>
        <Box
          sx={{
            p: 2.5,
            border: '1px solid #CBD5E1',
            borderRadius: '8px',
            backgroundColor: '#FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                INVOICE STATEMENT
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {invoice.invoiceNumber}
              </Typography>
            </Box>
            <Box sx={{ textAlign: 'right' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {formatPeriodLabel(invoice.billingPeriod)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Status: {invoice.timelineStatus}
              </Typography>
            </Box>
          </Box>

          <Divider />

          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Billed To
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {customer.name}
              </Typography>
              <Typography variant="caption" sx={{ display: 'block' }}>
                {customer.phone}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {customer.address}, {customer.areaName}
              </Typography>
            </Box>
            <Box sx={{ textAlign: 'right' }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Billing Period
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {formatKarachiDate(invoice.periodStartDate)} – {formatKarachiDate(invoice.periodEndDate)}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                Due Date: {formatKarachiDate(invoice.dueDate)}
              </Typography>
            </Box>
          </Box>

          <Divider />

          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2">Package ({invoice.packageSpeedSnapshot})</Typography>
              <Typography variant="body2" className="tabular-nums">
                {formatPkr(invoice.originalAmountPaisa)}
              </Typography>
            </Box>
            {invoice.adjustmentPaisa !== 0 && (
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="body2">
                  Adjustment ({invoice.adjustmentReason || 'Manual'})
                </Typography>
                <Typography variant="body2" className="tabular-nums">
                  {invoice.adjustmentPaisa > 0 ? '+' : ''}
                  {formatPkr(invoice.adjustmentPaisa)}
                </Typography>
              </Box>
            )}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                Net Amount Billed
              </Typography>
              <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                {formatPkr(invoice.amountDuePaisa)}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="body2">Verified Payments Applied</Typography>
              <Typography variant="body2" className="tabular-nums" sx={{ color: '#15803D' }}>
                -{formatPkr(invoice.paidPaisa)}
              </Typography>
            </Box>
            <Divider />
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Balance Remaining
              </Typography>
              <Typography variant="subtitle1" className="tabular-nums" sx={{ fontWeight: 700 }}>
                {formatPkr(invoice.remainingPaisa)}
              </Typography>
            </Box>
          </Box>

          {invoice.allocations.length > 0 && (
            <>
              <Divider />
              <Box>
                <Typography variant="caption" sx={{ fontWeight: 700, display: 'block', mb: 0.5 }}>
                  Verified Payment Breakdown
                </Typography>
                {invoice.allocations.map((a: any) => (
                  <Box key={a.id} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography variant="caption" color="text.secondary">
                      {formatKarachiDateTime(a.createdAt)} · {a.paymentMethod}
                    </Typography>
                    <Typography variant="caption" className="tabular-nums">
                      {formatPkr(a.allocatedAmountPaisa)}
                    </Typography>
                  </Box>
                ))}
              </Box>
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
};
