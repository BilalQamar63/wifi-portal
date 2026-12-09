import React, { useCallback, useEffect, useState } from 'react';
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
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import {
  useAdjustSettlementInvoiceMutation,
  useGetSuperAdminAuditLogsQuery,
  useGetSuperAdminPaymentSettingsQuery,
  useGetSuperAdminSettlementsQuery,
  useLazyGetSuperAdminSettlementReceiptUrlQuery,
  useRejectSettlementPaymentMutation,
  useUpdateSuperAdminPaymentSettingsMutation,
  useVerifySettlementPaymentMutation,
} from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import { formatPkr } from '../../lib/utils/money';
import { formatKarachiDate, formatKarachiDateTime } from '../../lib/utils/timezone';

const PAYMENT_METHODS = [
  { method: 'JAZZCASH', label: 'JazzCash' },
  { method: 'EASYPAISA', label: 'Easypaisa' },
  { method: 'RAAST', label: 'Raast' },
  { method: 'BANK_TRANSFER', label: 'Bank Transfer' },
] as const;

type PaymentInstructionRow = {
  method: (typeof PAYMENT_METHODS)[number]['method'];
  accountTitle: string;
  accountNumber: string;
  instructions: string;
};

const EMPTY_PAYMENT_INSTRUCTIONS: PaymentInstructionRow[] = PAYMENT_METHODS.map(({ method }) => ({
  method,
  accountTitle: '',
  accountNumber: '',
  instructions: '',
}));

export const SuperAdminSettlementsPage: React.FC = () => {
  const { data, isLoading } = useGetSuperAdminSettlementsQuery();
  const { data: paymentSettings, isLoading: loadingPaymentSettings } =
    useGetSuperAdminPaymentSettingsQuery();
  const [savePaymentSettings, { isLoading: savingPaymentSettings }] =
    useUpdateSuperAdminPaymentSettingsMutation();
  const [adjustInvoice, { isLoading: adjusting }] = useAdjustSettlementInvoiceMutation();
  const [verifyPayment, { isLoading: verifyingPayment }] = useVerifySettlementPaymentMutation();
  const [rejectPayment, { isLoading: rejectingPayment }] = useRejectSettlementPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetSuperAdminSettlementReceiptUrlQuery();

  const [adjustTarget, setAdjustTarget] = useState<any>(null);
  const [adjustmentPkr, setAdjustmentPkr] = useState('0');
  const [adjustmentReason, setAdjustmentReason] = useState('');

  const [rejectTarget, setRejectTarget] = useState<any>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [paymentInstructions, setPaymentInstructions] =
    useState<PaymentInstructionRow[]>(EMPTY_PAYMENT_INSTRUCTIONS);
  const [settingsError, setSettingsError] = useState('');
  const [settingsSaved, setSettingsSaved] = useState(false);
  const loadSettlementReceiptUrl = useCallback(() => {
    if (!receiptPaymentId) return Promise.reject(new Error('No settlement receipt selected'));
    return triggerReceiptUrl(receiptPaymentId).unwrap();
  }, [receiptPaymentId, triggerReceiptUrl]);

  useEffect(() => {
    if (!paymentSettings) return;
    setPaymentInstructions(
      EMPTY_PAYMENT_INSTRUCTIONS.map((emptyRow) => ({
        ...emptyRow,
        ...(paymentSettings.paymentMethods || []).find(
          (configured: PaymentInstructionRow) => configured.method === emptyRow.method
        ),
      }))
    );
  }, [paymentSettings]);

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsError('');
    setSettingsSaved(false);
    const configuredMethods = paymentInstructions.filter(
      (row) => row.accountTitle.trim() || row.accountNumber.trim() || row.instructions.trim()
    );
    if (
      configuredMethods.some(
        (row) => row.accountTitle.trim().length < 2 || row.accountNumber.trim().length < 3
      )
    ) {
      setSettingsError('Enter both an account name and account number for each configured method.');
      return;
    }

    try {
      await savePaymentSettings({ paymentMethods: configuredMethods }).unwrap();
      setSettingsSaved(true);
    } catch (err: any) {
      setSettingsError(err?.data?.error || 'Failed to save payment details');
    }
  };

  const updatePaymentInstruction = (
    method: PaymentInstructionRow['method'],
    field: 'accountTitle' | 'accountNumber' | 'instructions',
    value: string
  ) => {
    setSettingsError('');
    setSettingsSaved(false);
    setPaymentInstructions((rows) =>
      rows.map((row) => (row.method === method ? { ...row, [field]: value } : row))
    );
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
          Subscription invoices are generated from each provider's negotiated monthly fee. Review payment history and verify submitted receipts.
        </Typography>
      </Box>

      <Card sx={{ mb: 3 }}>
        <CardContent sx={{ p: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
            Payment Details for Providers
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Add the wallet or bank details providers should pay. These are shown in the provider settlement form.
          </Typography>
          <form onSubmit={handleSavePaymentSettings}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {settingsError && <Alert severity="error">{settingsError}</Alert>}
              {settingsSaved && <Alert severity="success">Payment details saved.</Alert>}
              {paymentInstructions.map((row) => (
                <Box
                  key={row.method}
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', md: '150px 1fr 1fr' },
                    gap: 1.5,
                    alignItems: 'center',
                  }}
                >
                  <Typography variant="body2" sx={{ fontWeight: 700 }}>
                    {PAYMENT_METHODS.find((option) => option.method === row.method)?.label}
                  </Typography>
                  <TextField
                    size="small"
                    label="Account holder name"
                    value={row.accountTitle}
                    onChange={(e) =>
                      updatePaymentInstruction(row.method, 'accountTitle', e.target.value)
                    }
                  />
                  <TextField
                    size="small"
                    label="Wallet number / IBAN"
                    value={row.accountNumber}
                    onChange={(e) =>
                      updatePaymentInstruction(row.method, 'accountNumber', e.target.value)
                    }
                  />
                  <TextField
                    size="small"
                    label="Optional payment instructions"
                    value={row.instructions}
                    onChange={(e) =>
                      updatePaymentInstruction(row.method, 'instructions', e.target.value)
                    }
                    sx={{ gridColumn: { md: '2 / 4' } }}
                  />
                </Box>
              ))}
              <Box>
                <Button
                  type="submit"
                  variant="contained"
                  startIcon={<SaveOutlinedIcon />}
                  disabled={savingPaymentSettings || loadingPaymentSettings}
                >
                  {savingPaymentSettings ? 'Saving...' : 'Save Payment Details'}
                </Button>
              </Box>
            </Box>
          </form>
        </CardContent>
      </Card>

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
                              disabled={verifyingPayment || rejectingPayment}
                              onClick={() => verifyPayment(p.id)}
                            >
                              Approve
                            </Button>
                            <Button
                              size="small"
                              variant="outlined"
                              color="error"
                              disabled={verifyingPayment || rejectingPayment}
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
            <Button
              type="submit"
              variant="contained"
              color="error"
              disabled={rejectingPayment || verifyingPayment}
            >
              {rejectingPayment ? 'Rejecting...' : 'Reject Payment'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Receipt Preview Dialog */}
      <AuthorizedReceiptDialog
        open={Boolean(receiptPaymentId)}
        title="Settlement Receipt Screenshot"
        onClose={() => setReceiptPaymentId(null)}
        loadUrl={receiptPaymentId ? loadSettlementReceiptUrl : null}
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
