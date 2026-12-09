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
  FormControlLabel,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import type { TimelineInvoice } from './YearlyBillingTimeline';
import { planPaymentAllocation } from '../../../lib/billing/allocations';
import { formatPkr } from '../../../lib/utils/money';
import { formatBillingDateRange, formatPeriodLabel } from '../../../lib/utils/timezone';
import { useRecordProviderCustomerPaymentMutation } from '../../../store/api/billingApi';

interface RecordCustomerPaymentDialogProps {
  open: boolean;
  onClose: () => void;
  customerId: string;
  customerName: string;
  invoices: TimelineInvoice[];
  workers: Array<{ id: string; name: string }>;
  preselectedInvoiceId?: string | null;
}

export const RecordCustomerPaymentDialog: React.FC<RecordCustomerPaymentDialogProps> = ({
  open,
  onClose,
  customerId,
  customerName,
  invoices,
  workers,
  preselectedInvoiceId,
}) => {
  const [recordPayment, { isLoading }] = useRecordProviderCustomerPaymentMutation();

  const openInvoices = useMemo(
    () =>
      invoices
        .filter((inv) => inv.status !== 'CANCELLED' && inv.remainingPaisa > 0)
        .sort((a, b) => a.billingPeriod.localeCompare(b.billingPeriod)),
    [invoices]
  );

  const [amountPkr, setAmountPkr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [collectedByWorkerId, setCollectedByWorkerId] = useState('');
  const [transactionReference, setTransactionReference] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedInvoiceIds, setSelectedInvoiceIds] = useState<string[]>([]);
  const [autoAllocate, setAutoAllocate] = useState(true);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!open) return;
    setErr('');
    setPaymentMethod('CASH');
    setCollectedByWorkerId('');
    setTransactionReference('');
    setNotes('');
    setIdempotencyKey(`prov-pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);

    if (preselectedInvoiceId) {
      const target = openInvoices.find((i) => i.id === preselectedInvoiceId);
      setSelectedInvoiceIds(target ? [target.id] : []);
      setAutoAllocate(false);
      setAmountPkr(target ? String(target.remainingPaisa / 100) : '');
    } else if (openInvoices.length > 0) {
      setSelectedInvoiceIds([]);
      setAutoAllocate(true);
      setAmountPkr(String(openInvoices[0].remainingPaisa / 100));
    } else {
      setSelectedInvoiceIds([]);
      setAutoAllocate(true);
      setAmountPkr('');
    }
  }, [open, preselectedInvoiceId, openInvoices]);

  const toggleInvoice = (invId: string) => {
    setAutoAllocate(false);
    setSelectedInvoiceIds((prev) =>
      prev.includes(invId) ? prev.filter((id) => id !== invId) : [...prev, invId]
    );
  };

  const amountPaisa = Math.round((Number(amountPkr) || 0) * 100);

  const preview = useMemo(() => {
    if (!Number.isInteger(amountPaisa) || amountPaisa <= 0) return null;
    try {
      return planPaymentAllocation({
        paymentAmountPaisa: amountPaisa,
        invoices: openInvoices.map((inv) => ({
          id: inv.id,
          billingPeriod: inv.billingPeriod,
          amountDuePaisa: inv.amountDuePaisa,
          allocatedPaisa: inv.paidPaisa,
          dueDate: new Date(inv.dueDate),
          status: inv.status as any,
        })),
        selectedInvoiceIds: autoAllocate ? null : selectedInvoiceIds,
      });
    } catch {
      return null;
    }
  }, [amountPaisa, openInvoices, autoAllocate, selectedInvoiceIds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (amountPaisa <= 0) {
      setErr('Enter a positive payment amount in PKR.');
      return;
    }
    try {
      await recordPayment({
        customerId,
        amountPkr: Number(amountPkr),
        paymentMethod,
        collectedByWorkerId: collectedByWorkerId || null,
        selectedInvoiceIds: !autoAllocate && selectedInvoiceIds.length > 0 ? selectedInvoiceIds : undefined,
        transactionReference,
        notes,
        idempotencyKey,
      }).unwrap();
      onClose();
    } catch (error: any) {
      setErr(error?.data?.error || 'Failed to record customer payment');
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <form onSubmit={handleSubmit}>
        <DialogTitle>Record Verified Payment — {customerName}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {err && <Alert severity="error">{err}</Alert>}

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
            <TextField
              label="Amount Received (PKR)"
              type="number"
              slotProps={{ htmlInput: { min: 1, step: 'any' } }}
              value={amountPkr}
              onChange={(e) => setAmountPkr(e.target.value)}
              required
              fullWidth
            />
            <TextField
              select
              label="Payment Method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              required
              fullWidth
            >
              <MenuItem value="CASH">Cash</MenuItem>
              <MenuItem value="JAZZCASH">JazzCash</MenuItem>
              <MenuItem value="EASYPAISA">Easypaisa</MenuItem>
              <MenuItem value="BANK_TRANSFER">Bank Transfer</MenuItem>
              <MenuItem value="RAAST">Raast</MenuItem>
              <MenuItem value="OTHER">Other</MenuItem>
            </TextField>
          </Box>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
            <TextField
              select
              label="Collected By Worker (optional)"
              value={collectedByWorkerId}
              onChange={(e) => setCollectedByWorkerId(e.target.value)}
              fullWidth
            >
              <MenuItem value="">Direct to Provider / Office</MenuItem>
              {workers.map((w) => (
                <MenuItem key={w.id} value={w.id}>
                  {w.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Receipt / TID Reference"
              placeholder="Optional"
              value={transactionReference}
              onChange={(e) => setTransactionReference(e.target.value)}
              fullWidth
            />
          </Box>

          {/* Invoice Selection for Multi-Month / Advance Payments */}
          <Box
            sx={{
              p: 1.75,
              borderRadius: '8px',
              border: '1px solid #E2E8F0',
              backgroundColor: '#F8FAFC',
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }}>
                Target Invoices ({openInvoices.length} open)
              </Typography>
              <FormControlLabel
                control={
                  <Checkbox
                    size="small"
                    checked={autoAllocate}
                    onChange={(e) => {
                      setAutoAllocate(e.target.checked);
                      if (e.target.checked) setSelectedInvoiceIds([]);
                    }}
                  />
                }
                label={<Typography variant="caption">Auto-allocate oldest due first</Typography>}
              />
            </Box>

            {openInvoices.length === 0 ? (
              <Typography variant="caption" color="text.secondary">
                No unpaid invoices found. Full payment will be stored as Available Customer Credit.
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 170, overflowY: 'auto' }}>
                {openInvoices.map((inv) => {
                  const checked = !autoAllocate && selectedInvoiceIds.includes(inv.id);
                  return (
                    <Box
                      key={inv.id}
                      sx={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        px: 1,
                        py: 0.4,
                        borderRadius: '6px',
                        backgroundColor: checked ? '#ECFDF5' : 'transparent',
                      }}
                    >
                      <FormControlLabel
                        control={
                          <Checkbox
                            size="small"
                            checked={checked}
                            onChange={() => toggleInvoice(inv.id)}
                          />
                        }
                        label={
                          <Typography variant="body2">
                            <strong>{formatPeriodLabel(inv.billingPeriod)}</strong>{' '}
                            <span className="text-xs text-slate-500">
                              ({formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)})
                            </span>
                            {inv.timelineStatus === 'UPCOMING' && (
                              <span className="text-xs text-slate-500"> · Upcoming</span>
                            )}
                          </Typography>
                        }
                      />
                      <Typography variant="caption" className="tabular-nums" sx={{ fontWeight: 700 }}>
                        {formatPkr(inv.remainingPaisa)}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>

          {/* Live Allocation Preview */}
          {preview && (
            <Box
              data-testid="payment-allocation-preview"
              sx={{
                p: 1.75,
                borderRadius: '8px',
                border: '1px solid #BBF7D0',
                backgroundColor: '#F0FDF4',
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#15803D', display: 'block', mb: 0.75 }}>
                Allocation Preview
              </Typography>
              {preview.allocations.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  No open selected invoices — full amount goes to Customer Credit.
                </Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                  {preview.allocations.map((a) => (
                    <Box
                      key={a.invoiceId}
                      sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                    >
                      <Typography variant="caption" sx={{ color: '#0F172A' }}>
                        {formatPeriodLabel(a.billingPeriod)} → <strong>{a.newStatus}</strong>
                      </Typography>
                      <Typography variant="caption" className="tabular-nums" sx={{ fontWeight: 700, color: '#15803D' }}>
                        {formatPkr(a.allocatedAmountPaisa)}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
              {preview.unallocatedCreditPaisa > 0 && (
                <Typography variant="caption" sx={{ display: 'block', mt: 0.75, color: '#0F766E', fontWeight: 600 }}>
                  Remaining {formatPkr(preview.unallocatedCreditPaisa)} added to Available Customer Credit
                </Typography>
              )}
            </Box>
          )}

          <TextField
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            fullWidth
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={isLoading}>
            {isLoading ? 'Saving...' : 'Confirm Payment'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};
