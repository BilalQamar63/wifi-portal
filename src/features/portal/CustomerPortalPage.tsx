import React, { useCallback, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  FormControlLabel,
  Radio,
  RadioGroup,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import { useParams } from 'next/navigation';
import {
  useAuthorizePortalReceiptReplaceMutation,
  useAuthorizePortalUploadMutation,
  useGetCustomerPortalQuery,
  useLazyGetPortalReceiptUrlQuery,
  useRemovePortalReceiptMutation,
  useReplacePortalReceiptMutation,
  useSubmitPortalPaymentMutation,
} from '../../store/api/billingApi';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { CloudinaryImageUpload } from '../../components/common/CloudinaryImageUpload';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import {
  formatBillingDateRange,
  formatPeriodLabel,
} from '../../lib/utils/timezone';

export const CustomerPortalPage: React.FC = () => {
  const token = useParams<{ token: string }>()?.token;
  const { data, isLoading, isError } = useGetCustomerPortalQuery(token || '', {
    skip: !token,
  });
  const [authorizeUpload] = useAuthorizePortalUploadMutation();
  const [submitPayment, { isLoading: submitting }] = useSubmitPortalPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetPortalReceiptUrlQuery();
  const [authorizeReplace] = useAuthorizePortalReceiptReplaceMutation();
  const [replaceReceipt] = useReplacePortalReceiptMutation();
  const [removeReceipt, { isLoading: removingReceipt }] = useRemovePortalReceiptMutation();

  const [submitOpen, setSubmitOpen] = useState(false);
  const [submitBillingPeriod, setSubmitBillingPeriod] = useState('');
  const [submitBillingPeriods, setSubmitBillingPeriods] = useState<string[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<
    '' | 'JAZZCASH' | 'EASYPAISA' | 'BANK_TRANSFER' | 'RAAST'
  >('');
  const [uploadedAsset, setUploadedAsset] = useState<{
    uploadTicketId: string;
    publicId: string;
  } | null>(null);
  const [submitErr, setSubmitErr] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  const [viewPaymentId, setViewPaymentId] = useState<string | null>(null);
  const [replacePaymentId, setReplacePaymentId] = useState<string | null>(null);
  const [replaceErr, setReplaceErr] = useState('');

  const openSubmitModal = (billingPeriod?: string) => {
    setSubmitBillingPeriod(billingPeriod || '');
    setSubmitBillingPeriods(billingPeriod ? [billingPeriod] : []);
    setPaymentMethod('');
    setUploadedAsset(null);
    setSubmitErr('');
    setSubmitOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSubmitErr('');

    if (!uploadedAsset) {
      setSubmitErr('Please upload your payment receipt screenshot first.');
      return;
    }
    if (!paymentMethod) {
      setSubmitErr('Please select where you made the payment.');
      return;
    }
    if (!submitBillingPeriod && submitBillingPeriods.length === 0) {
      setSubmitErr('Select at least one unpaid billing month.');
      return;
    }

    try {
      await submitPayment({
        token,
        billingPeriod: submitBillingPeriod || undefined,
        billingPeriods: submitBillingPeriod ? undefined : submitBillingPeriods,
        paymentMethod,
        uploadTicketId: uploadedAsset.uploadTicketId,
        publicId: uploadedAsset.publicId,
      }).unwrap();
      setSubmitOpen(false);
      setUploadedAsset(null);
      setSubmitSuccess(
        'Payment screenshot submitted! Your balance will update as soon as your provider verifies the receipt.'
      );
    } catch (err: any) {
      setSubmitErr(err?.data?.error || 'Failed to submit payment');
    }
  };

  const handleRemovePendingReceipt = async (paymentId: string) => {
    if (!token) return;
    try {
      await removeReceipt({ token, paymentId }).unwrap();
      setSubmitSuccess('Receipt image removed. You can upload a replacement screenshot at any time before verification.');
    } catch (err: any) {
      setSubmitErr(err?.data?.error || 'Failed to remove receipt image');
    }
  };

  const loadAuthorizedReceipt = useCallback(() => {
    if (!token || !viewPaymentId) {
      return Promise.reject(new Error('No receipt selected'));
    }
    return triggerReceiptUrl({ token, paymentId: viewPaymentId }).unwrap();
  }, [token, viewPaymentId, triggerReceiptUrl]);

  if (isLoading) {
    return (
      <Box sx={{ maxWidth: 960, mx: 'auto', p: 2.5 }}>
        <Skeleton variant="rounded" height={120} sx={{ mb: 2 }} />
        <Skeleton variant="rounded" height={240} />
      </Box>
    );
  }

  if (isError || !data) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2, backgroundColor: '#F8FAFC' }}>
        <Card sx={{ maxWidth: 440, width: '100%' }}>
          <CardContent sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
              Payment Link Unavailable
            </Typography>
            <Typography variant="body2" color="text.secondary">
              This private billing link is invalid, expired, or has been revoked by your internet provider. Please request a fresh link from support.
            </Typography>
          </CardContent>
        </Card>
      </Box>
    );
  }

  const pendingSubmissions = (data.payments || []).filter(
    (p: any) => p.verificationStatus === 'PENDING_VERIFICATION'
  );
  const pendingPeriods = new Set(
    pendingSubmissions
      .map((p: any) => p.targetBillingPeriod)
      .filter((period: string | null): period is string => Boolean(period))
  );
  const earliestOpenPeriod = (data.invoices || [])
    .filter((inv: any) => inv.remainingPaisa > 0)
    .sort((a: any, b: any) => a.billingPeriod.localeCompare(b.billingPeriod))[0]?.billingPeriod;

  return (
    <Box sx={{ minHeight: '100vh', backgroundColor: '#F8FAFC', pb: 6 }}>
      {/* Mobile-first Header */}
      <Box sx={{ backgroundColor: '#FFFFFF', borderBottom: '1px solid #E2E8F0', py: 2, px: 2 }}>
        <Box
          sx={{
            maxWidth: 960,
            mx: 'auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 1.5,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            {data.provider.logo && (
              <Box
                component="img"
                src={data.provider.logo}
                alt={data.provider.name}
                sx={{
                  width: 40,
                  height: 40,
                  borderRadius: 1.5,
                  objectFit: 'cover',
                  border: '1px solid #E2E8F0',
                }}
              />
            )}
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 700, color: '#0F172A' }}>
                {data.provider.name}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Subscriber: <strong>{data.customer.name}</strong> · {data.customer.packageSpeed}
              </Typography>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: '#475569' }}>
              <PhoneOutlinedIcon fontSize="small" />
              <Typography variant="body2" className="tabular-nums">
                Support: {formatDisplayPhone(data.provider.supportPhone)}
              </Typography>
            </Box>
          </Box>
        </Box>
      </Box>

      <Box sx={{ maxWidth: 960, mx: 'auto', px: 2, pt: 3 }}>
        {submitSuccess && (
          <Alert severity="info" sx={{ mb: 2.5 }} onClose={() => setSubmitSuccess('')}>
            {submitSuccess}
          </Alert>
        )}

        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <KpiCard title="Monthly Package" value={formatPkr(data.customer.monthlyPricePaisa)} />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <KpiCard
              title="Total Outstanding"
              value={formatPkr(data.summary.totalOutstandingPaisa)}
              tone={data.summary.totalOutstandingPaisa > 0 ? 'error' : 'success'}
            />
          </Grid>
          <Grid size={{ xs: 6, sm: 4, md: 2.4 }}>
            <KpiCard title="Total Paid" value={formatPkr(data.summary.totalPaidPaisa)} tone="success" />
          </Grid>
          <Grid size={{ xs: 6, sm: 6, md: 2.4 }}>
            <KpiCard
              title="Pending Months"
              value={data.summary.pendingMonths + data.summary.overdueMonths + data.summary.partialMonths}
              tone="warning"
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 2.4 }}>
            <KpiCard title="Paid Months" value={data.summary.paidMonths} tone="success" />
          </Grid>
        </Grid>

        {/* Visually separated Pending Screenshot Submissions notice */}
        {pendingSubmissions.length > 0 && (
          <Card sx={{ mb: 3, borderColor: '#BFDBFE', backgroundColor: '#EFF6FF' }}>
            <CardContent sx={{ p: 2.25 }}>
              <Typography variant="subtitle2" color="#1D4ED8" sx={{ fontWeight: 700, mb: 1 }}>
                Submitted Payment — Verification Pending ({pendingSubmissions.length})
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
                Pending screenshot uploads are not deducted from your outstanding dues until approved by {data.provider.name}.
              </Typography>
              {pendingSubmissions.map((p: any) => (
                <Box
                  key={p.id}
                  sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    py: 1,
                    borderTop: '1px solid #DBEAFE',
                    flexWrap: 'wrap',
                    gap: 1,
                  }}
                >
                  <Typography variant="body2">
                    <strong>{formatPkr(p.amountPaisa)}</strong> via {p.paymentMethod} · Ref: {p.transactionReference} ({p.targetBillingPeriod})
                  </Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    {p.hasReceipt && (
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<ReceiptLongOutlinedIcon fontSize="small" />}
                        onClick={() => setViewPaymentId(p.id)}
                      >
                        Receipt
                      </Button>
                    )}
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<SwapHorizOutlinedIcon fontSize="small" />}
                      onClick={() => {
                        setReplaceErr('');
                        setReplacePaymentId(p.id);
                      }}
                    >
                      {p.hasReceipt ? 'Replace' : 'Upload'}
                    </Button>
                    {p.hasReceipt && (
                      <Button
                        size="small"
                        color="error"
                        variant="outlined"
                        startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                        disabled={removingReceipt}
                        onClick={() => void handleRemovePendingReceipt(p.id)}
                      >
                        Remove
                      </Button>
                    )}
                    <StatusBadge status="SUBMITTED" />
                    <StatusBadge status="PENDING_VERIFICATION" />
                  </Box>
                </Box>
              ))}
            </CardContent>
          </Card>
        )}

        {/* Monthly Billing Table */}
        <Card sx={{ mb: 3 }}>
          <CardContent sx={{ p: { xs: 2, sm: 2.5 } }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                Monthly Billing Statement
              </Typography>
              <Button
                size="small"
                variant="contained"
                disabled={
                  !(data.invoices || []).some(
                    (inv: any) =>
                      inv.remainingPaisa > 0 && !pendingPeriods.has(inv.billingPeriod)
                  )
                }
                onClick={() => {
                  setSubmitBillingPeriod('');
                  setSubmitBillingPeriods([]);
                  setPaymentMethod('');
                  setUploadedAsset(null);
                  setSubmitErr('');
                  setSubmitOpen(true);
                }}
              >
                Pay for Multiple Months
              </Button>
            </Box>

            {/* Mobile stacked statement cards */}
            <Box sx={{ display: { xs: 'flex', sm: 'none' }, flexDirection: 'column', gap: 1.5 }}>
              {(data.invoices || []).length === 0 ? (
                <Typography variant="body2" color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                  No monthly invoices issued yet.
                </Typography>
              ) : (
                data.invoices.map((inv: any) => (
                  <Box
                    key={inv.id}
                    sx={{
                      p: 1.5,
                      borderRadius: 1.5,
                      border: '1px solid #E2E8F0',
                      backgroundColor: '#F8FAFC',
                    }}
                  >
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
                      <Box>
                        <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A' }}>
                          {formatPeriodLabel(inv.billingPeriod)}
                        </Typography>
                        {inv.periodStartDate && inv.periodEndDate && (
                          <Typography variant="caption" color="text.secondary">
                            {inv.invoiceNumber ? `${inv.invoiceNumber} · ` : ''}
                            {formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)}
                          </Typography>
                        )}
                      </Box>
                      <StatusBadge status={inv.timelineStatus || inv.status} />
                    </Box>
                    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Bill
                        </Typography>
                        <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {formatPkr(inv.amountDuePaisa)}
                        </Typography>
                      </Box>
                      {inv.remainingPaisa > 0 && (
                        <Button
                          size="small"
                          variant="outlined"
                          sx={{ mt: 1.25 }}
                          onClick={() => openSubmitModal(inv.billingPeriod)}
                          disabled={
                            inv.billingPeriod !== earliestOpenPeriod ||
                            pendingPeriods.has(inv.billingPeriod)
                          }
                        >
                          {pendingPeriods.has(inv.billingPeriod)
                            ? 'Verification Pending'
                            : inv.billingPeriod === earliestOpenPeriod
                            ? 'Submit Payment'
                            : 'Previous Month Due'}
                        </Button>
                      )}
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Paid
                        </Typography>
                        <Typography variant="body2" className="tabular-nums" sx={{ color: '#15803D', fontWeight: 600 }}>
                          {formatPkr(inv.paidPaisa)}
                        </Typography>
                      </Box>
                      <Box>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          Remaining
                        </Typography>
                        <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                          {formatPkr(inv.remainingPaisa)}
                        </Typography>
                      </Box>
                    </Box>
                  </Box>
                ))
              )}
            </Box>

            {/* Desktop / Tablet statement table */}
            <TableContainer sx={{ display: { xs: 'none', sm: 'block' } }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Month</TableCell>
                    <TableCell align="right">Bill</TableCell>
                    <TableCell align="right">Paid</TableCell>
                    <TableCell align="right">Remaining</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Action</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(data.invoices || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} align="center">
                        No monthly invoices issued yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    data.invoices.map((inv: any) => (
                      <TableRow key={inv.id}>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {formatPeriodLabel(inv.billingPeriod)}
                          </Typography>
                          {inv.periodStartDate && inv.periodEndDate && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                              {inv.invoiceNumber ? `${inv.invoiceNumber} · ` : ''}
                              {formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ whiteSpace: 'nowrap' }}>
                          {formatPkr(inv.amountDuePaisa)}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D', whiteSpace: 'nowrap' }}>
                          {formatPkr(inv.paidPaisa)}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {formatPkr(inv.remainingPaisa)}
                        </TableCell>
                        <TableCell><StatusBadge status={inv.timelineStatus || inv.status} /></TableCell>
                        <TableCell align="right">
                          {inv.remainingPaisa > 0 && (
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => openSubmitModal(inv.billingPeriod)}
                              disabled={
                                inv.billingPeriod !== earliestOpenPeriod ||
                                pendingPeriods.has(inv.billingPeriod)
                              }
                            >
                              {pendingPeriods.has(inv.billingPeriod)
                                ? 'Pending'
                                : inv.billingPeriod === earliestOpenPeriod
                                ? 'Submit'
                                : 'Previous Due'}
                            </Button>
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

      </Box>

      {/* Submit Payment Modal */}
      <Dialog open={submitOpen} onClose={() => setSubmitOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleSubmit}>
          <DialogTitle>
            Submit Payment Screenshot
            {submitBillingPeriod
              ? ` — ${formatPeriodLabel(submitBillingPeriod)}`
              : submitBillingPeriods.length > 0
              ? ` — ${submitBillingPeriods.length} Month${submitBillingPeriods.length > 1 ? 's' : ''}`
              : ' — Select Months'}
          </DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {submitErr && <Alert severity="error">{submitErr}</Alert>}
            {!submitBillingPeriod && (
              <Box
                sx={{
                  p: 1.5,
                  borderRadius: 1.5,
                  border: '1px solid #E2E8F0',
                  backgroundColor: '#F8FAFC',
                }}
              >
                <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
                  Select Unpaid Months
                </Typography>
                {(data.invoices || [])
                  .filter((inv: any) => inv.remainingPaisa > 0)
                  .filter((inv: any) => !pendingPeriods.has(inv.billingPeriod))
                  .sort((a: any, b: any) => a.billingPeriod.localeCompare(b.billingPeriod))
                  .map((inv: any) => (
                    <FormControlLabel
                      key={inv.id}
                      sx={{ display: 'flex', m: 0, py: 0.25 }}
                      control={
                        <Checkbox
                          size="small"
                          checked={submitBillingPeriods.includes(inv.billingPeriod)}
                          onChange={(e) => {
                            setSubmitBillingPeriods((current) =>
                              e.target.checked
                                ? [...current, inv.billingPeriod]
                                : current.filter((period) => period !== inv.billingPeriod)
                            );
                          }}
                        />
                      }
                      label={
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 2 }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {formatPeriodLabel(inv.billingPeriod)}
                          </Typography>
                          <Typography variant="body2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                            {formatPkr(inv.remainingPaisa)}
                          </Typography>
                        </Box>
                      }
                    />
                  ))}
              </Box>
            )}
            <CloudinaryImageUpload
              label="Payment Receipt Screenshot"
              helperText="Upload your payment screenshot (JPG/PNG/WebP, max 5 MB)"
              onRequestUploadAuth={(meta) =>
                authorizeUpload({ token: token || '', ...meta }).unwrap()
              }
              onUploaded={(res) =>
                setUploadedAsset({
                  uploadTicketId: res.uploadTicketId,
                  publicId: res.publicId,
                })
              }
              onRemove={() => setUploadedAsset(null)}
            />
            <Box
              sx={{
                p: 1.5,
                borderRadius: 1.5,
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
              }}
            >
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.75 }}>
                Where did you pay?
              </Typography>
              <RadioGroup
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(
                    e.target.value as 'JAZZCASH' | 'EASYPAISA' | 'BANK_TRANSFER' | 'RAAST'
                  )
                }
              >
                <FormControlLabel value="JAZZCASH" control={<Radio size="small" />} label="JazzCash" />
                <FormControlLabel value="EASYPAISA" control={<Radio size="small" />} label="Easypaisa" />
                <FormControlLabel value="BANK_TRANSFER" control={<Radio size="small" />} label="Bank Account" />
                <FormControlLabel value="RAAST" control={<Radio size="small" />} label="Raast ID" />
              </RadioGroup>
            </Box>

          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setSubmitOpen(false)}>Cancel</Button>
            <Button
              type="submit"
              variant="contained"
              disabled={
                submitting ||
                !uploadedAsset ||
                !paymentMethod ||
                (!submitBillingPeriod && submitBillingPeriods.length === 0)
              }
            >
              {submitting ? 'Submitting...' : 'Submit Payment'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Replace Pending Receipt Dialog */}
      <Dialog
        open={Boolean(replacePaymentId)}
        onClose={() => setReplacePaymentId(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Replace Pending Receipt Screenshot</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {replaceErr && <Alert severity="error">{replaceErr}</Alert>}
          {replacePaymentId && token && (
            <CloudinaryImageUpload
              label="New Payment Receipt Screenshot"
              onRequestUploadAuth={(meta) =>
                authorizeReplace({ token, paymentId: replacePaymentId, ...meta }).unwrap()
              }
              onUploaded={async (res) => {
                setReplaceErr('');
                try {
                  await replaceReceipt({
                    token,
                    paymentId: replacePaymentId,
                    uploadTicketId: res.uploadTicketId,
                    publicId: res.publicId,
                  }).unwrap();
                  setReplacePaymentId(null);
                  setSubmitSuccess('Payment screenshot updated.');
                } catch (err: any) {
                  setReplaceErr(err?.data?.error || 'Failed to save replacement screenshot');
                }
              }}
            />
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setReplacePaymentId(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Authorized Receipt Viewer */}
      <AuthorizedReceiptDialog
        open={Boolean(viewPaymentId)}
        title="Payment Receipt Screenshot"
        onClose={() => setViewPaymentId(null)}
        loadUrl={viewPaymentId ? loadAuthorizedReceipt : null}
      />
    </Box>
  );
};
