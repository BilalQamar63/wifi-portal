import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  useAdjustSettlementInvoiceMutation,
  useCreateSettlementInvoiceMutation,
  useGetSuperAdminAuditLogsQuery,
  useGetSuperAdminSettlementsQuery,
  useLazyGetSuperAdminSettlementReceiptUrlQuery,
  useRejectSettlementPaymentMutation,
  useVerifySettlementPaymentMutation,
} from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import { formatPkr } from '../../lib/utils/money';
import { formatKarachiDate, formatKarachiDateTime, getCurrentBillingPeriod } from '../../lib/utils/timezone';

export const SuperAdminSettlementsPage: React.FC = () => {
  const { data, isLoading } = useGetSuperAdminSettlementsQuery();
  const [createInvoice, { isLoading: creating }] = useCreateSettlementInvoiceMutation();
  const [adjustInvoice, { isLoading: adjusting }] = useAdjustSettlementInvoiceMutation();
  const [verifyPayment] = useVerifySettlementPaymentMutation();
  const [rejectPayment] = useRejectSettlementPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetSuperAdminSettlementReceiptUrlQuery();

  const [createOpen, setCreateOpen] = useState(false);
  const [providerId, setProviderId] = useState('');
  const [billingPeriod, setBillingPeriod] = useState(getCurrentBillingPeriod());
  const [description, setDescription] = useState('Monthly Platform Subscription');
  const [amountDuePkr, setAmountDuePkr] = useState('15000');
  const [dueDate, setDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [formErr, setFormErr] = useState('');

  const [adjustTarget, setAdjustTarget] = useState<any>(null);
  const [adjustmentPkr, setAdjustmentPkr] = useState('0');
  const [adjustmentReason, setAdjustmentReason] = useState('');

  const [rejectTarget, setRejectTarget] = useState<any>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    try {
      await createInvoice({
        providerId,
        billingPeriod,
        description,
        amountDuePkr: Number(amountDuePkr),
        adjustmentPkr: 0,
        dueDate,
      }).unwrap();
      setCreateOpen(false);
    } catch (err: any) {
      setFormErr(err?.data?.error || 'Failed to create settlement invoice');
    }
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    await adjustInvoice({
      id: adjustTarget.id,
      body: { adjustmentPkr: Number(adjustmentPkr), adjustmentReason },
    });
    setAdjustTarget(null);
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    await rejectPayment({ id: rejectTarget.id, reason: rejectReason });
    setRejectTarget(null);
    setRejectReason('');
  };

  return (
    <SuperAdminShell title="Provider Settlements" breadcrumbs={['Super Admin', 'Settlements']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Configure provider dues, adjust balances with reasons, and verify submitted settlement receipts.
        </Typography>
        <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={() => setCreateOpen(true)}>
          Create Settlement Invoice
        </Button>
      </Box>

      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
            Submitted Settlement Payments
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Provider</TableCell>
                  <TableCell>Month</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Method</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Receipt</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {!isLoading && (data?.payments || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} align="center">
                      No settlement payments submitted yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data?.payments || []).map((p: any) => (
                    <TableRow key={p.id}>
                      <TableCell sx={{ fontWeight: 600 }}>{p.providerName}</TableCell>
                      <TableCell>{p.billingPeriod}</TableCell>
                      <TableCell align="right" className="tabular-nums">{formatPkr(p.amountPaisa)}</TableCell>
                      <TableCell>{p.paymentMethod}</TableCell>
                      <TableCell>{p.transactionReference}</TableCell>
                      <TableCell>
                        {p.hasReceipt ? (
                          <Button
                            size="small"
                            startIcon={<ReceiptLongOutlinedIcon fontSize="small" />}
                            onClick={() => setReceiptPaymentId(p.id)}
                          >
                            View
                          </Button>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={p.verificationStatus} />
                      </TableCell>
                      <TableCell align="right">
                        {p.verificationStatus === 'PENDING_VERIFICATION' ? (
                          <Box sx={{ display: 'inline-flex', gap: 1 }}>
                            <Button
                              size="small"
                              variant="contained"
                              color="success"
                              onClick={() => verifyPayment(p.id)}
                            >
                              Approve
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              onClick={() => setRejectTarget(p)}
                            >
                              Reject
                            </Button>
                          </Box>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {p.rejectionReason || formatKarachiDateTime(p.verifiedAt || p.createdAt)}
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
            Provider Settlement Invoices
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Provider</TableCell>
                  <TableCell>Period</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell align="right">Base Due</TableCell>
                  <TableCell align="right">Adjustment</TableCell>
                  <TableCell align="right">Paid</TableCell>
                  <TableCell align="right">Remaining</TableCell>
                  <TableCell>Due Date</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.invoices || []).map((inv: any) => (
                  <TableRow key={inv.id}>
                    <TableCell sx={{ fontWeight: 600 }}>{inv.providerName}</TableCell>
                    <TableCell>{inv.billingPeriod}</TableCell>
                    <TableCell>
                      {inv.description}
                      {inv.adjustmentReason && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Adj: {inv.adjustmentReason}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right" className="tabular-nums">{formatPkr(inv.amountDuePaisa)}</TableCell>
                    <TableCell align="right" className="tabular-nums">{formatPkr(inv.adjustmentPaisa)}</TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                      {formatPkr(inv.paidPaisa)}
                    </TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                      {formatPkr(inv.remainingPaisa)}
                    </TableCell>
                    <TableCell>{formatKarachiDate(inv.dueDate)}</TableCell>
                    <TableCell>
                      <StatusBadge status={inv.status} />
                    </TableCell>
                    <TableCell align="right">
                      <Button
                        size="small"
                        onClick={() => {
                          setAdjustTarget(inv);
                          setAdjustmentPkr(String((inv.adjustmentPaisa || 0) / 100));
                          setAdjustmentReason(inv.adjustmentReason || '');
                        }}
                      >
                        Adjust Dues
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      {/* Create Invoice Dialog */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleCreateInvoice}>
          <DialogTitle>Create Settlement Invoice</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {formErr && <Alert severity="error">{formErr}</Alert>}
            <TextField
              select
              label="Provider"
              value={providerId}
              onChange={(e) => setProviderId(e.target.value)}
              required
              fullWidth
            >
              {(data?.providers || []).map((p: any) => (
                <MenuItem key={p.id} value={p.id}>
                  {p.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Billing Period (YYYY-MM)"
              value={billingPeriod}
              onChange={(e) => setBillingPeriod(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Amount Due (PKR)"
              type="number"
              value={amountDuePkr}
              onChange={(e) => setAmountDuePkr(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Due Date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              required
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating}>
              Create Invoice
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Adjust Dues Dialog */}
      <Dialog open={Boolean(adjustTarget)} onClose={() => setAdjustTarget(null)} maxWidth="xs" fullWidth>
        <form onSubmit={handleAdjust}>
          <DialogTitle>Adjust Settlement Dues</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              label="Adjustment Amount (PKR, negative for credit)"
              type="number"
              value={adjustmentPkr}
              onChange={(e) => setAdjustmentPkr(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Reason for Adjustment"
              value={adjustmentReason}
              onChange={(e) => setAdjustmentReason(e.target.value)}
              required
              multiline
              rows={2}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setAdjustTarget(null)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={adjusting}>
              Save Adjustment
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Reject Reason Dialog */}
      <Dialog open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} maxWidth="xs" fullWidth>
        <form onSubmit={handleReject}>
          <DialogTitle>Reject Settlement Payment</DialogTitle>
          <DialogContent sx={{ pt: 1 }}>
            <TextField
              label="Rejection Reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              required
              multiline
              rows={2}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="contained" color="error">
              Reject Payment
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Receipt Preview Dialog */}
      <AuthorizedReceiptDialog
        open={Boolean(receiptPaymentId)}
        title="Settlement Receipt Screenshot"
        onClose={() => setReceiptPaymentId(null)}
        loadUrl={
          receiptPaymentId ? () => triggerReceiptUrl(receiptPaymentId).unwrap() : null
        }
      />
    </SuperAdminShell>
  );
};

export const SuperAdminAuditLogsPage: React.FC = () => {
  const { data } = useGetSuperAdminAuditLogsQuery();

  return (
    <SuperAdminShell title="Platform Audit Logs" breadcrumbs={['Super Admin', 'Audit Logs']}>
      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Timestamp</TableCell>
                  <TableCell>Actor</TableCell>
                  <TableCell>Role</TableCell>
                  <TableCell>Provider</TableCell>
                  <TableCell>Action</TableCell>
                  <TableCell>Entity</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.logs || []).map((log: any) => (
                  <TableRow key={log.id}>
                    <TableCell className="tabular-nums">{formatKarachiDateTime(log.createdAt)}</TableCell>
                    <TableCell>{log.actorName}</TableCell>
                    <TableCell>{log.actorRole}</TableCell>
                    <TableCell>{log.providerName || 'Platform'}</TableCell>
                    <TableCell sx={{ fontFamily: '"JetBrains Mono", monospace', fontSize: '0.78rem' }}>
                      {log.action}
                    </TableCell>
                    <TableCell>{log.entityType}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </SuperAdminShell>
  );
};
