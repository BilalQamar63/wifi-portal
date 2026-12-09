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
  Grid,
  MenuItem,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { useNavigate, useParams } from 'react-router-dom';
import {
  useGenerateCustomerPortalLinkMutation,
  useGetCustomerProfileQuery,
  useGetProviderAreasQuery,
  useLazyGetProviderReceiptUrlQuery,
  useRevokeCustomerPortalLinkMutation,
  useReverseCustomerPaymentMutation,
  useUpdateCustomerMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDateTime, formatPeriodLabel } from '../../lib/utils/timezone';

export const ProviderCustomerProfilePage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, isLoading } = useGetCustomerProfileQuery(id!);
  const { data: areasData } = useGetProviderAreasQuery();

  const [updateCustomer, { isLoading: saving }] = useUpdateCustomerMutation();
  const [generateLink] = useGenerateCustomerPortalLinkMutation();
  const [revokeLink] = useRevokeCustomerPortalLinkMutation();
  const [reversePayment, { isLoading: reversing }] = useReverseCustomerPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetProviderReceiptUrlQuery();

  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editAreaId, setEditAreaId] = useState('');
  const [editSpeed, setEditSpeed] = useState('');
  const [editPricePkr, setEditPricePkr] = useState('');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');

  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<any>(null);
  const [reverseReason, setReverseReason] = useState('');
  const loadPaymentReceiptUrl = useCallback(() => {
    if (!receiptPaymentId) return Promise.reject(new Error('No payment receipt selected'));
    return triggerReceiptUrl(receiptPaymentId).unwrap();
  }, [receiptPaymentId, triggerReceiptUrl]);

  const openEdit = () => {
    if (!data?.customer) return;
    setEditName(data.customer.name);
    setEditAddress(data.customer.address);
    setEditAreaId(data.customer.areaId);
    setEditSpeed(data.customer.packageSpeed);
    setEditPricePkr(String(data.customer.monthlyPricePaisa / 100));
    setEditStatus(data.customer.status);
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateCustomer({
      id: id!,
      body: {
        name: editName,
        address: editAddress,
        areaId: editAreaId,
        packageSpeed: editSpeed,
        monthlyPricePkr: Number(editPricePkr),
        status: editStatus,
      },
    }).unwrap();
    setEditOpen(false);
  };

  const handleGenerateLink = async () => {
    const res = await generateLink(id!).unwrap();
    setGeneratedUrl(`${window.location.origin}/pay/${res.portalToken}`);
    setCopied(false);
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    await reversePayment({ id: reverseTarget.id, reason: reverseReason }).unwrap();
    setReverseTarget(null);
    setReverseReason('');
  };

  return (
    <ProviderShell
      title={data?.customer?.name || 'Customer Profile'}
      breadcrumbs={['Provider', 'Customers', data?.customer?.name || 'Profile']}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 1.5 }}>
        <Button startIcon={<ArrowBackOutlinedIcon />} onClick={() => navigate('/provider/customers')}>
          Back to Customers
        </Button>
        {data?.customer && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={openEdit}>
              Edit Customer
            </Button>
            <Button variant="contained" startIcon={<LinkOutlinedIcon />} onClick={handleGenerateLink}>
              {data.customer.hasActivePortalLink ? 'Regenerate Pay Link' : 'Generate Pay Link'}
            </Button>
            {data.customer.hasActivePortalLink && (
              <Button
                color="error"
                variant="outlined"
                startIcon={<LinkOffOutlinedIcon />}
                onClick={() => revokeLink(id!)}
              >
                Revoke Link
              </Button>
            )}
          </Box>
        )}
      </Box>

      {generatedUrl && (
        <Alert
          severity="success"
          sx={{ mb: 2.5 }}
          action={
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                size="small"
                startIcon={<ContentCopyOutlinedIcon />}
                onClick={async () => {
                  await navigator.clipboard.writeText(generatedUrl);
                  setCopied(true);
                }}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
              <Button
                size="small"
                startIcon={<OpenInNewOutlinedIcon />}
                onClick={() => navigate(new URL(generatedUrl).pathname)}
              >
                Open Portal
              </Button>
            </Box>
          }
        >
          New private payment portal link: <strong>{generatedUrl}</strong>
        </Alert>
      )}

      {isLoading || !data ? (
        <Skeleton variant="rounded" height={240} />
      ) : (
        <>
          <Card sx={{ mb: 3 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {data.customer.name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                    {formatDisplayPhone(data.customer.phone)} · {data.customer.address} · {data.customer.areaName}
                  </Typography>
                  <Typography variant="body2" sx={{ mt: 1 }}>
                    Package: <strong>{data.customer.packageSpeed}</strong> ({formatPkr(data.customer.monthlyPricePaisa)}/month · Due day {data.customer.dueDay})
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <StatusBadge status={data.customer.status} />
                </Box>
              </Box>
            </CardContent>
          </Card>

          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Total Billed" value={formatPkr(data.summary.totalBilledPaisa)} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Total Paid" value={formatPkr(data.summary.totalPaidPaisa)} tone="success" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Outstanding Dues"
                value={formatPkr(data.summary.totalOutstandingPaisa)}
                tone={data.summary.totalOutstandingPaisa > 0 ? 'error' : 'success'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Paid Months" value={data.summary.paidMonths} tone="success" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Partial Months" value={data.summary.partialMonths} tone="warning" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Pending / Overdue"
                value={data.summary.pendingMonths + data.summary.overdueMonths}
                tone="error"
              />
            </Grid>
          </Grid>

          {data.summary.availableCreditPaisa > 0 && (
            <Alert severity="info" sx={{ mb: 3 }}>
              Customer has an unallocated overpayment credit balance of{' '}
              <strong>{formatPkr(data.summary.availableCreditPaisa)}</strong> that will automatically apply to future bills.
            </Alert>
          )}

          <Card sx={{ mb: 3 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Monthly Invoice History
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Month</TableCell>
                      <TableCell>Package Snapshot</TableCell>
                      <TableCell align="right">Bill Amount</TableCell>
                      <TableCell align="right">Paid Amount</TableCell>
                      <TableCell align="right">Remaining</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.invoices.map((inv: any) => (
                      <TableRow key={inv.id}>
                        <TableCell sx={{ fontWeight: 600 }}>{formatPeriodLabel(inv.billingPeriod)}</TableCell>
                        <TableCell>{inv.packageSpeedSnapshot}</TableCell>
                        <TableCell align="right" className="tabular-nums">{formatPkr(inv.amountDuePaisa)}</TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                          {formatPkr(inv.paidPaisa)}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {formatPkr(inv.remainingPaisa)}
                        </TableCell>
                        <TableCell><StatusBadge status={inv.status} /></TableCell>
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
                Payment History
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell align="right">Amount</TableCell>
                      <TableCell>Method</TableCell>
                      <TableCell>Month</TableCell>
                      <TableCell>Reference</TableCell>
                      <TableCell>Collected / Verified By</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Receipt</TableCell>
                      <TableCell align="right">Audit</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.payments.map((p: any) => (
                      <TableRow key={p.id}>
                        <TableCell>{formatKarachiDateTime(p.createdAt)}</TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                          {formatPkr(p.amountPaisa)}
                        </TableCell>
                        <TableCell>{p.paymentMethod}</TableCell>
                        <TableCell>{p.targetBillingPeriod || 'Auto'}</TableCell>
                        <TableCell>{p.transactionReference || '—'}</TableCell>
                        <TableCell>
                          {p.collectedByWorkerName
                            ? `Worker: ${p.collectedByWorkerName}`
                            : p.verifiedByName || '—'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={p.verificationStatus} />
                        </TableCell>
                        <TableCell>
                          {p.hasReceipt ? (
                            <Button
                              size="small"
                              startIcon={<ReceiptLongOutlinedIcon fontSize="small" />}
                              onClick={() => setReceiptPaymentId(p.id)}
                            >
                              Receipt
                            </Button>
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell align="right">
                          {p.verificationStatus === 'VERIFIED' && p.amountPaisa > 0 && (
                            <Button
                              size="small"
                              color="error"
                              onClick={() => setReverseTarget(p)}
                            >
                              Reverse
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
        </>
      )}

      {/* Edit Customer Dialog */}
      <Dialog open={editOpen} onClose={() => setEditOpen(false)} maxWidth="sm" fullWidth>
        <form onSubmit={handleSaveEdit}>
          <DialogTitle>Edit Customer</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField label="Name" value={editName} onChange={(e) => setEditName(e.target.value)} required fullWidth />
            <TextField label="Address" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} required fullWidth />
            <TextField
              select
              label="Area"
              value={editAreaId}
              onChange={(e) => setEditAreaId(e.target.value)}
              required
              fullWidth
            >
              {(areasData?.areas || []).map((a: any) => (
                <MenuItem key={a.id} value={a.id}>
                  {a.name}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="Package Speed"
              value={editSpeed}
              onChange={(e) => setEditSpeed(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Monthly Price (PKR — applies to future bills only)"
              type="number"
              value={editPricePkr}
              onChange={(e) => setEditPricePkr(e.target.value)}
              required
              fullWidth
            />
            <TextField
              select
              label="Account Status"
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as any)}
              fullWidth
            >
              <MenuItem value="ACTIVE">Active</MenuItem>
              <MenuItem value="INACTIVE">Inactive</MenuItem>
              <MenuItem value="SUSPENDED">Suspended</MenuItem>
            </TextField>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={saving}>
              Save Changes
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Receipt Preview */}
      <AuthorizedReceiptDialog
        open={Boolean(receiptPaymentId)}
        title="Payment Screenshot"
        onClose={() => setReceiptPaymentId(null)}
        loadUrl={receiptPaymentId ? loadPaymentReceiptUrl : null}
      />

      {/* Auditable Reversal Dialog */}
      <Dialog open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} maxWidth="xs" fullWidth>
        <form onSubmit={handleReverse}>
          <DialogTitle>Reverse Verified Payment</DialogTitle>
          <DialogContent sx={{ pt: 1 }}>
            <Alert severity="warning" sx={{ mb: 2 }}>
              Verified payments cannot be deleted. Reversal creates an auditable negative entry and recalculates invoice balances.
            </Alert>
            <TextField
              label="Reversal Reason (required)"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              required
              multiline
              rows={2}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button type="submit" variant="contained" color="error" disabled={reversing}>
              Confirm Reversal
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </ProviderShell>
  );
};
