import React, { useCallback, useState } from 'react';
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
import DownloadOutlinedIcon from '@mui/icons-material/DownloadOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import {
  useAuthorizeSettlementUploadMutation,
  useConfirmCashHandoverMutation,
  useGetProviderAreasQuery,
  useGetProviderHandoversQuery,
  useGetProviderReportsQuery,
  useGetProviderSettlementsQuery,
  useLazyGetProviderReceiptUrlQuery,
  useRejectCashHandoverMutation,
  useSubmitProviderSettlementPaymentMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { KpiCard } from '../../components/common/KpiCard';
import { CloudinaryImageUpload } from '../../components/common/CloudinaryImageUpload';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import {
  formatKarachiDate,
  formatKarachiDateTime,
  formatPeriodLabel,
  getCurrentBillingPeriod,
  listRecentPeriods,
} from '../../lib/utils/timezone';

export const ProviderHandoversPage: React.FC = () => {
  const { data } = useGetProviderHandoversQuery();
  const [confirmHandover] = useConfirmCashHandoverMutation();
  const [rejectHandover] = useRejectCashHandoverMutation();

  const [rejectTarget, setRejectTarget] = useState<any>(null);
  const [reason, setReason] = useState('');

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    await rejectHandover({ id: rejectTarget.id, reason }).unwrap();
    setRejectTarget(null);
    setReason('');
  };

  return (
    <ProviderShell title="Worker Cash Handovers" breadcrumbs={['Provider', 'Cash Handovers']}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
        Confirm cash handed over by field collectors. Unconfirmed handovers remain in worker custody.
      </Typography>
      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Worker</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Notes</TableCell>
                  <TableCell>Submitted</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.handovers || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} align="center" sx={{ py: 4 }}>
                      No cash handovers submitted yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data?.handovers || []).map((h: any) => (
                    <TableRow key={h.id}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{h.workerName}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatDisplayPhone(h.workerPhone)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                        {formatPkr(h.amountPaisa)}
                      </TableCell>
                      <TableCell>{h.notes || '—'}</TableCell>
                      <TableCell>{formatKarachiDateTime(h.submittedAt)}</TableCell>
                      <TableCell><StatusBadge status={h.status} /></TableCell>
                      <TableCell align="right">
                        {h.status === 'PENDING' ? (
                          <Box sx={{ display: 'inline-flex', gap: 1 }}>
                            <Button
                              size="small"
                              variant="contained"
                              color="success"
                              onClick={() => confirmHandover(h.id)}
                            >
                              Confirm Received
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              onClick={() => setRejectTarget(h)}
                            >
                              Dispute
                            </Button>
                          </Box>
                        ) : (
                          <Typography variant="caption" color="text.secondary">
                            {h.rejectionReason ||
                              (h.confirmedAt ? formatKarachiDateTime(h.confirmedAt) : '—')}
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

      <Dialog open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} maxWidth="xs" fullWidth>
        <form onSubmit={handleReject}>
          <DialogTitle>Dispute Cash Handover</DialogTitle>
          <DialogContent sx={{ pt: 1 }}>
            <TextField
              label="Dispute / Rejection Reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              multiline
              rows={2}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button type="submit" variant="contained" color="error">
              Reject Handover
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </ProviderShell>
  );
};

export const ProviderReportsPage: React.FC = () => {
  const [billingPeriod, setBillingPeriod] = useState(getCurrentBillingPeriod());
  const [areaId, setAreaId] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const periods = listRecentPeriods(6);

  const { data: areasData } = useGetProviderAreasQuery();
  const { data } = useGetProviderReportsQuery({ billingPeriod, areaId, status });

  const exportCsvUrl = `/api/provider/reports?billingPeriod=${encodeURIComponent(
    billingPeriod
  )}&areaId=${encodeURIComponent(areaId)}&status=${encodeURIComponent(status)}&format=csv`;

  return (
    <ProviderShell title="Reports & Exports" breadcrumbs={['Provider', 'Reports']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 1.5 }}>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
          <TextField
            select
            size="small"
            label="Month"
            value={billingPeriod}
            onChange={(e) => setBillingPeriod(e.target.value)}
            sx={{ minWidth: 180 }}
          >
            {periods.map((p) => (
              <MenuItem key={p} value={p}>
                {formatPeriodLabel(p)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Area"
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
            sx={{ minWidth: 165 }}
          >
            <MenuItem value="ALL">All Areas</MenuItem>
            {(areasData?.areas || []).map((a: any) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Bill Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            sx={{ minWidth: 145 }}
          >
            <MenuItem value="ALL">All</MenuItem>
            <MenuItem value="PAID">Paid</MenuItem>
            <MenuItem value="PARTIAL">Partial</MenuItem>
            <MenuItem value="PENDING">Pending</MenuItem>
            <MenuItem value="OVERDUE">Overdue</MenuItem>
          </TextField>
        </Box>

        <Button
          variant="contained"
          component="a"
          href={exportCsvUrl}
          startIcon={<DownloadOutlinedIcon />}
        >
          Export CSV
        </Button>
      </Box>

      {data?.totals && (
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 2, mb: 3 }}>
          <KpiCard title="Total Billed" value={formatPkr(data.totals.totalBilledPaisa)} />
          <KpiCard title="Total Collected" value={formatPkr(data.totals.totalPaidPaisa)} tone="success" />
          <KpiCard title="Remaining Balance" value={formatPkr(data.totals.totalRemainingPaisa)} tone="error" />
        </Box>
      )}

      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Customer</TableCell>
                  <TableCell>Area</TableCell>
                  <TableCell>Package</TableCell>
                  <TableCell align="right">Bill Amount</TableCell>
                  <TableCell align="right">Paid</TableCell>
                  <TableCell align="right">Remaining</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.rows || []).map((r: any, idx: number) => (
                  <TableRow key={idx}>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.customerName}</Typography>
                      <Typography variant="caption" color="text.secondary">{formatDisplayPhone(r.customerPhone)}</Typography>
                    </TableCell>
                    <TableCell>{r.areaName}</TableCell>
                    <TableCell>{r.packageSpeed}</TableCell>
                    <TableCell align="right" className="tabular-nums">{formatPkr(r.amountDuePaisa)}</TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                      {formatPkr(r.paidPaisa)}
                    </TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                      {formatPkr(r.remainingPaisa)}
                    </TableCell>
                    <TableCell><StatusBadge status={r.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </ProviderShell>
  );
};

export const ProviderSettlementsPage: React.FC = () => {
  const { data } = useGetProviderSettlementsQuery();
  const [authorizeUpload] = useAuthorizeSettlementUploadMutation();
  const [submitPayment, { isLoading: submitting }] = useSubmitProviderSettlementPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetProviderReceiptUrlQuery();

  const [payTarget, setPayTarget] = useState<any>(null);
  const [amountPkr, setAmountPkr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('BANK_TRANSFER');
  const [transactionReference, setTransactionReference] = useState('');
  const [notes, setNotes] = useState('');
  const [uploadedReceipt, setUploadedReceipt] = useState<{
    uploadTicketId: string;
    publicId: string;
  } | null>(null);
  const [errMsg, setErrMsg] = useState('');
  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const loadSettlementReceiptUrl = useCallback(() => {
    if (!receiptPaymentId) return Promise.reject(new Error('No settlement receipt selected'));
    return triggerReceiptUrl(receiptPaymentId).unwrap();
  }, [receiptPaymentId, triggerReceiptUrl]);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setErrMsg('');
    if (!uploadedReceipt) {
      setErrMsg('Upload the payment screenshot before submitting.');
      return;
    }
    if (!paymentInstruction) {
      setErrMsg('The selected payment method has no receiving details. Contact your platform administrator.');
      return;
    }

    try {
      await submitPayment({
        settlementInvoiceId: payTarget.id,
        amountPkr: Number(amountPkr),
        paymentMethod,
        transactionReference,
        notes,
        uploadTicketId: uploadedReceipt?.uploadTicketId,
        publicId: uploadedReceipt?.publicId,
      }).unwrap();
      setPayTarget(null);
      setUploadedReceipt(null);
    } catch (err: any) {
      setErrMsg(err?.data?.error || 'Failed to submit settlement payment');
    }
  };

  const paymentInstruction = (data?.paymentInstructions || []).find(
    (item: any) => item.method === paymentMethod
  );

  return (
    <ProviderShell title="Platform Settlements" breadcrumbs={['Provider', 'Settlements']}>
      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
            Settlement Invoices
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Month</TableCell>
                  <TableCell>Description</TableCell>
                  <TableCell align="right">Net Due</TableCell>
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
                    <TableCell>{inv.billingPeriod}</TableCell>
                    <TableCell>{inv.description}</TableCell>
                    <TableCell align="right" className="tabular-nums">{formatPkr(inv.netDuePaisa)}</TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>{formatPkr(inv.paidPaisa)}</TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>{formatPkr(inv.remainingPaisa)}</TableCell>
                    <TableCell>{formatKarachiDate(inv.dueDate)}</TableCell>
                    <TableCell><StatusBadge status={inv.status} /></TableCell>
                    <TableCell align="right">
                      {inv.remainingPaisa > 0 && (
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => {
                            setPayTarget(inv);
                            setAmountPkr(String(inv.remainingPaisa / 100));
                            setTransactionReference('');
                            setNotes('');
                            setUploadedReceipt(null);
                            setErrMsg('');
                          }}
                        >
                          Submit Payment
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Card>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
            Submitted Settlement History
          </Typography>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Period</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Method</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Receipt</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.payments || []).map((p: any) => (
                  <TableRow key={p.id}>
                    <TableCell>{formatKarachiDateTime(p.createdAt)}</TableCell>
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
                    <TableCell><StatusBadge status={p.verificationStatus} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Dialog open={Boolean(payTarget)} onClose={() => setPayTarget(null)} maxWidth="xs" fullWidth>
        <form onSubmit={handlePay}>
          <DialogTitle>Submit Settlement Payment</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {errMsg && <Alert severity="error">{errMsg}</Alert>}
            <TextField
              label="Amount (PKR)"
              type="number"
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
              fullWidth
            >
              <MenuItem value="BANK_TRANSFER">Bank Transfer</MenuItem>
              <MenuItem value="RAAST">Raast</MenuItem>
              <MenuItem value="JAZZCASH">JazzCash</MenuItem>
              <MenuItem value="EASYPAISA">Easypaisa</MenuItem>
            </TextField>
            {paymentInstruction ? (
              <Alert severity="info">
                <Typography variant="body2" sx={{ fontWeight: 700 }}>
                  Send payment to {paymentInstruction.accountTitle}
                </Typography>
                <Typography variant="body2">{paymentInstruction.accountNumber}</Typography>
                {paymentInstruction.instructions && (
                  <Typography variant="body2">{paymentInstruction.instructions}</Typography>
                )}
              </Alert>
            ) : (
              <Alert severity="warning">
                No receiving details are configured for this method. Contact your platform administrator before paying.
              </Alert>
            )}
            <TextField
              label="Transaction Reference"
              value={transactionReference}
              onChange={(e) => setTransactionReference(e.target.value)}
              required
              fullWidth
            />
            {payTarget && (
              <CloudinaryImageUpload
                label="Settlement Receipt Screenshot"
                helperText="Required: upload the payment screenshot (JPG/PNG/WebP, max 5 MB)"
                onRequestUploadAuth={(meta) =>
                  authorizeUpload({
                    settlementInvoiceId: payTarget.id,
                    ...meta,
                  }).unwrap()
                }
                onUploaded={(res) =>
                  setUploadedReceipt({
                    uploadTicketId: res.uploadTicketId,
                    publicId: res.publicId,
                  })
                }
                onRemove={() => setUploadedReceipt(null)}
              />
            )}
            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button
              type="submit"
              variant="contained"
              disabled={submitting || !uploadedReceipt || !paymentInstruction}
            >
              {submitting ? 'Submitting...' : 'Submit Payment'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <AuthorizedReceiptDialog
        open={Boolean(receiptPaymentId)}
        title="Settlement Receipt Screenshot"
        onClose={() => setReceiptPaymentId(null)}
        loadUrl={receiptPaymentId ? loadSettlementReceiptUrl : null}
      />
    </ProviderShell>
  );
};
