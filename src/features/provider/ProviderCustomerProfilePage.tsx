import React, { useMemo, useState } from 'react';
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
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import { useParams } from 'next/navigation';
import { useNavigate } from '../../lib/navigation';
import {
  useGenerateCustomerPortalLinkMutation,
  useGetCustomerProfileQuery,
  useGetProviderAreasQuery,
  useGetProviderWorkersQuery,
  useLazyGetProviderReceiptUrlQuery,
  useRevokeCustomerPortalLinkMutation,
  useReverseCustomerPaymentMutation,
  useUpdateCustomerMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { AuthorizedReceiptDialog } from '../../components/common/AuthorizedReceiptViewerDialog';
import type { TimelineInvoice } from './components/YearlyBillingTimeline';
import { MonthInvoiceDetailDrawer } from './components/MonthInvoiceDetailDrawer';
import { RecordCustomerPaymentDialog } from './components/RecordCustomerPaymentDialog';
import {
  AdjustInvoiceDialog,
  AllocateCreditDialog,
  GenerateCustomerInvoiceDialog,
  PrintableInvoiceDialog,
} from './components/CustomerBillingModals';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone, formatPhoneInput } from '../../lib/utils/phone';
import {
  formatBillingDateRange,
  formatKarachiDate,
  formatPeriodLabel,
} from '../../lib/utils/timezone';

export const ProviderCustomerProfilePage: React.FC = () => {
  const id = useParams<{ id: string }>()?.id;
  const navigate = useNavigate();
  const { data, isLoading } = useGetCustomerProfileQuery(id ?? '', { skip: !id });
  const { data: areasData } = useGetProviderAreasQuery();
  const { data: workersData } = useGetProviderWorkersQuery();

  const [updateCustomer, { isLoading: saving }] = useUpdateCustomerMutation();
  const [generateLink] = useGenerateCustomerPortalLinkMutation();
  const [revokeLink] = useRevokeCustomerPortalLinkMutation();
  const [reversePayment, { isLoading: reversing }] = useReverseCustomerPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetProviderReceiptUrlQuery();

  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [actionBanner, setActionBanner] = useState('');

  // Invoice drawer state
  const [drawerPeriod, setDrawerPeriod] = useState<string | null>(null);

  // Modals state
  const [recordPaymentOpen, setRecordPaymentOpen] = useState(false);
  const [preselectedInvoiceId, setPreselectedInvoiceId] = useState<string | null>(null);
  const [allocateCreditOpen, setAllocateCreditOpen] = useState(false);
  const [allocateTargetInvoiceId, setAllocateTargetInvoiceId] = useState<string | null>(null);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [generateInitialBillingPeriod, setGenerateInitialBillingPeriod] = useState<string | null>(
    null
  );
  const [adjustTarget, setAdjustTarget] = useState<TimelineInvoice | null>(null);
  const [printTarget, setPrintTarget] = useState<TimelineInvoice | null>(null);

  // Edit customer dialog state
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAltPhone, setEditAltPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editAreaId, setEditAreaId] = useState('');
  const [editServiceType, setEditServiceType] = useState<'WIFI' | 'CABLE' | 'BOTH'>('WIFI');
  const [editSpeed, setEditSpeed] = useState('');
  const [editPricePkr, setEditPricePkr] = useState('');
  const [editDueDay, setEditDueDay] = useState('15');
  const [editGraceDays, setEditGraceDays] = useState('');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [editErr, setEditErr] = useState('');

  const [receiptPaymentId, setReceiptPaymentId] = useState<string | null>(null);
  const [reverseTarget, setReverseTarget] = useState<any>(null);
  const [reverseReason, setReverseReason] = useState('');

  const invoices: TimelineInvoice[] = data?.invoices || [];
  const payments: any[] = data?.payments || [];

  const drawerInvoice = useMemo(() => {
    if (!drawerPeriod) return null;
    const matches = invoices.filter((i) => i.billingPeriod === drawerPeriod);
    return matches.find((i) => i.status !== 'CANCELLED') || matches[0] || null;
  }, [drawerPeriod, invoices]);

  const pendingPaymentsForDrawer = useMemo(() => {
    if (!drawerPeriod) return [];
    return payments.filter(
      (p) =>
        p.verificationStatus === 'PENDING_VERIFICATION' &&
        p.targetBillingPeriod === drawerPeriod
    );
  }, [drawerPeriod, payments]);

  const openEdit = () => {
    if (!data?.customer) return;
    setEditName(data.customer.name);
    setEditPhone(formatDisplayPhone(data.customer.phone));
    setEditAltPhone(
      data.customer.alternatePhone ? formatDisplayPhone(data.customer.alternatePhone) : ''
    );
    setEditAddress(data.customer.address);
    setEditAreaId(data.customer.areaId);
    setEditServiceType(data.customer.serviceType || 'WIFI');
    setEditSpeed(data.customer.packageSpeed);
    setEditPricePkr(String(data.customer.monthlyPricePaisa / 100));
    setEditDueDay(String(data.customer.dueDay || 15));
    setEditGraceDays(
      data.customer.graceDays !== null && data.customer.graceDays !== undefined
        ? String(data.customer.graceDays)
        : ''
    );
    setEditStatus(data.customer.status);
    setEditErr('');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditErr('');
    try {
      await updateCustomer({
        id: id!,
        body: {
          name: editName,
          phone: editPhone,
          alternatePhone: editAltPhone,
          address: editAddress,
          areaId: editAreaId,
          serviceType: editServiceType,
          packageSpeed: editServiceType === 'CABLE' ? 'Cable TV' : editSpeed,
          monthlyPricePkr: Number(editPricePkr),
          dueDay: Number(editDueDay),
          graceDays: editGraceDays !== '' ? Number(editGraceDays) : null,
          status: editStatus,
        },
      }).unwrap();
      setEditOpen(false);
    } catch (err: any) {
      setEditErr(err?.data?.error || 'Failed to update customer');
    }
  };

  const handleToggleDeactivate = async () => {
    if (!data?.customer) return;
    const nextStatus = data.customer.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await updateCustomer({
      id: id!,
      body: { status: nextStatus },
    }).unwrap();
    setActionBanner(
      nextStatus === 'INACTIVE'
        ? 'Customer deactivated. Past billing records remain preserved and future auto-billing is stopped.'
        : 'Customer reactivated for future billing cycles.'
    );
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

  const handleGenerateMonthFromDrawer = (period: string) => {
    setGenerateInitialBillingPeriod(period);
    setGenerateDialogOpen(true);
  };

  const activeWorkers = (workersData?.workers || []).map((w: any) => ({
    id: w.id,
    name: w.name,
  }));

  return (
    <ProviderShell
      title={data?.customer?.name || 'Customer Profile'}
      breadcrumbs={['Provider', 'Customers', data?.customer?.name || 'Profile']}
    >
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 2.5,
          flexWrap: 'wrap',
          gap: 1.5,
        }}
      >
        <Button startIcon={<ArrowBackOutlinedIcon />} onClick={() => navigate('/provider/customers')}>
          Back to Customers
        </Button>
        {data?.customer && (
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button
              variant="contained"
              startIcon={<PaymentsOutlinedIcon />}
              onClick={() => {
                setPreselectedInvoiceId(null);
                setRecordPaymentOpen(true);
              }}
            >
              Add Payment
            </Button>
            <Button
              variant="outlined"
              startIcon={<ReceiptOutlinedIcon />}
              disabled={data.customer.status !== 'ACTIVE'}
              onClick={() => {
                setGenerateInitialBillingPeriod(null);
                setGenerateDialogOpen(true);
              }}
            >
              Create Bill
            </Button>
            {data.summary.availableCreditPaisa > 0 && (
              <Button
                variant="outlined"
                startIcon={<AccountBalanceWalletOutlinedIcon />}
                onClick={() => {
                  setAllocateTargetInvoiceId(null);
                  setAllocateCreditOpen(true);
                }}
              >
                Allocate Credit
              </Button>
            )}
            <Button variant="outlined" startIcon={<EditOutlinedIcon />} onClick={openEdit}>
              Edit Details
            </Button>
            <Button variant="outlined" startIcon={<LinkOutlinedIcon />} onClick={handleGenerateLink}>
              {data.customer.hasActivePortalLink ? 'Reset Payment Link' : 'Create Payment Link'}
            </Button>
            {data.customer.hasActivePortalLink && (
              <Button
                color="error"
                variant="outlined"
                startIcon={<LinkOffOutlinedIcon />}
                onClick={() => revokeLink(id!)}
              >
                Disable Payment Link
              </Button>
            )}
            <Button
              color={data.customer.status === 'ACTIVE' ? 'warning' : 'success'}
              variant="outlined"
              onClick={handleToggleDeactivate}
              disabled={saving}
            >
              {data.customer.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
            </Button>
          </Box>
        )}
      </Box>

      {actionBanner && (
        <Alert severity="success" sx={{ mb: 2.5 }} onClose={() => setActionBanner('')}>
          {actionBanner}
        </Alert>
      )}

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
          {/* Customer Profile Header */}
          <Card sx={{ mb: 3 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  flexWrap: 'wrap',
                  gap: 2,
                }}
              >
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700, color: '#0F172A' }}>
                    {data.customer.name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.35 }}>
                    {formatDisplayPhone(data.customer.phone)}
                    {data.customer.alternatePhone
                      ? ` · Alt: ${formatDisplayPhone(data.customer.alternatePhone)}`
                      : ''}{' '}
                    · {data.customer.address} · {data.customer.areaName}
                  </Typography>
                  <Typography variant="body2" sx={{ mt: 1, color: '#334155' }}>
                    Service: <strong>{data.customer.serviceType}</strong> · Package:{' '}
                    <strong>{data.customer.packageSpeed}</strong> ({formatPkr(data.customer.monthlyPricePaisa)}
                    /month) · Due Day{' '}
                    <strong>{data.customer.dueDay}</strong> · Started{' '}
                    {formatKarachiDate(data.customer.billingStartDate)}
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <StatusBadge status={data.customer.status} />
                </Box>
              </Box>
            </CardContent>
          </Card>

          {/* 6 Financial Summary Categories */}
          <Grid container spacing={2} sx={{ mb: 2 }}>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Previous Outstanding"
                subtitle="Old Dues"
                value={formatPkr(data.summary.previousOutstandingPaisa)}
                tone={data.summary.previousOutstandingPaisa > 0 ? 'error' : 'success'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Current Period Dues"
                subtitle="Current Cycle"
                value={formatPkr(data.summary.currentOutstandingPaisa)}
                tone={data.summary.currentOutstandingPaisa > 0 ? 'warning' : 'success'}
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Available Credit"
                subtitle="Unallocated"
                value={formatPkr(data.summary.availableCreditPaisa)}
                tone="info"
              />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard
                title="Verified Payments"
                subtitle="Lifetime Received"
                value={formatPkr(data.summary.totalVerifiedPaymentsPaisa)}
                tone="success"
              />
            </Grid>
          </Grid>

          {/* Concise Dues & Month Breakdown Strip */}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 1.5,
              mb: 3,
              px: 0.5,
            }}
          >
            <Typography variant="caption" color="text.secondary" className="tabular-nums">
              Total Billed: <strong>{formatPkr(data.summary.totalBilledPaisa)}</strong> · Total Open Balance:{' '}
              <strong>{formatPkr(data.summary.totalOutstandingPaisa)}</strong> · Paid Months:{' '}
              <strong>{data.summary.paidMonths}</strong> · Partial: <strong>{data.summary.partialMonths}</strong> ·
              Unpaid/Overdue: <strong>{data.summary.pendingMonths + data.summary.overdueMonths}</strong>
            </Typography>
          </Box>

          {data.summary.availableCreditPaisa > 0 && (
            <Alert
              severity="info"
              sx={{ mb: 3 }}
              action={
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    setAllocateTargetInvoiceId(null);
                    setAllocateCreditOpen(true);
                  }}
                >
                  Allocate Credit
                </Button>
              }
            >
              Customer has an unallocated verified credit balance of{' '}
              <strong>{formatPkr(data.summary.availableCreditPaisa)}</strong>.
            </Alert>
          )}

          {/* Monthly Billing */}
          <Card id="monthly-billing" sx={{ mb: 3 }}>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Monthly Billing
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Billing Month</TableCell>
                      <TableCell align="right">Bill Amount</TableCell>
                      <TableCell align="right">Paid</TableCell>
                      <TableCell align="right">Remaining</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Paid Date</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {invoices.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} align="center" sx={{ py: 3 }}>
                          No bills generated yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      invoices.map((inv: TimelineInvoice) => {
                        const pendingSubmission = payments.some(
                          (p: any) =>
                            p.verificationStatus === 'PENDING_VERIFICATION' &&
                            p.targetBillingPeriod === inv.billingPeriod
                        );
                        const verifiedAllocations = (inv.allocations || []).filter(
                          (a: any) => a.verificationStatus === 'VERIFIED'
                        );
                        const latestPaidDate = verifiedAllocations
                          .map((a: any) => a.verifiedAt || a.paymentCreatedAt)
                          .filter(Boolean)
                          .sort((a: string | Date, b: string | Date) => new Date(b).getTime() - new Date(a).getTime())[0];
                        const status =
                          inv.remainingPaisa === 0
                            ? 'PAID'
                            : pendingSubmission
                            ? 'PENDING_VERIFICATION'
                            : inv.paidPaisa > 0
                            ? 'PARTIAL'
                            : 'UNPAID';
                        return (
                          <TableRow
                            key={inv.id}
                            hover
                            sx={{ cursor: 'pointer' }}
                            onClick={() => setDrawerPeriod(inv.billingPeriod)}
                          >
                            <TableCell>
                              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                                {formatPeriodLabel(inv.billingPeriod)}
                              </Typography>
                              <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
                                {formatBillingDateRange(inv.periodStartDate, inv.periodEndDate, { includeYear: 'auto' })}
                              </Typography>
                            </TableCell>
                            <TableCell align="right" className="tabular-nums">
                              {formatPkr(inv.amountDuePaisa)}
                            </TableCell>
                            <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                              {formatPkr(inv.paidPaisa)}
                            </TableCell>
                            <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                              {formatPkr(inv.remainingPaisa)}
                            </TableCell>
                            <TableCell>
                              <StatusBadge
                                status={
                                  status === 'PENDING_VERIFICATION'
                                    ? 'PENDING_VERIFICATION'
                                    : status
                                }
                              />
                            </TableCell>
                            <TableCell sx={{ whiteSpace: 'nowrap' }}>
                              {status === 'PAID' && latestPaidDate
                                ? formatKarachiDate(latestPaidDate)
                                : '—'}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </>
      )}

      {/* Month Invoice Detail Drawer */}
      {data?.customer && (
        <MonthInvoiceDetailDrawer
          open={Boolean(drawerPeriod)}
          onClose={() => setDrawerPeriod(null)}
          billingPeriod={drawerPeriod}
          invoice={drawerInvoice}
          customer={data.customer}
          availableCreditPaisa={data.summary.availableCreditPaisa}
          pendingPaymentsForPeriod={pendingPaymentsForDrawer}
          onRecordPayment={(invId) => {
            setPreselectedInvoiceId(invId);
            setRecordPaymentOpen(true);
          }}
          onAllocateCredit={(invId) => {
            setAllocateTargetInvoiceId(invId);
            setAllocateCreditOpen(true);
          }}
          onAdjustInvoice={(inv) => setAdjustTarget(inv)}
          onPrintInvoice={(inv) => setPrintTarget(inv)}
          onGenerateMonthInvoice={handleGenerateMonthFromDrawer}
          onViewReceipt={(payId) => setReceiptPaymentId(payId)}
        />
      )}

      {/* Record Verified Payment Modal */}
      {data?.customer && (
        <RecordCustomerPaymentDialog
          open={recordPaymentOpen}
          onClose={() => setRecordPaymentOpen(false)}
          customerId={data.customer.id}
          customerName={data.customer.name}
          invoices={invoices}
          workers={activeWorkers}
          preselectedInvoiceId={preselectedInvoiceId}
        />
      )}

      {/* Allocate Credit Modal */}
      {data?.customer && (
        <AllocateCreditDialog
          open={allocateCreditOpen}
          onClose={() => setAllocateCreditOpen(false)}
          customerId={data.customer.id}
          availableCreditPaisa={data.summary.availableCreditPaisa}
          invoices={invoices}
          preselectedInvoiceId={allocateTargetInvoiceId}
        />
      )}

      {/* Generate Invoice Modal */}
      {data?.customer && (
        <GenerateCustomerInvoiceDialog
          open={generateDialogOpen}
          onClose={() => {
            setGenerateDialogOpen(false);
            setGenerateInitialBillingPeriod(null);
          }}
          initialBillingPeriod={generateInitialBillingPeriod}
          invoices={invoices}
          customerId={data.customer.id}
          customerName={data.customer.name}
          billingCycleAnchorDay={data.customer.billingCycleAnchorDay}
          billingStartDate={data.customer.billingStartDate}
          dueDay={data.customer.dueDay}
          graceDays={data.customer.graceDays}
        />
      )}

      {/* Adjust / Cancel Invoice Modal */}
      <AdjustInvoiceDialog
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        invoice={adjustTarget}
      />

      {/* Printable Invoice Dialog */}
      {data?.customer && (
        <PrintableInvoiceDialog
          open={Boolean(printTarget)}
          onClose={() => setPrintTarget(null)}
          invoice={printTarget}
          customer={data.customer}
        />
      )}

      {/* Edit Customer Dialog */}
      <Dialog open={editOpen} onClose={() => setEditOpen(false)} maxWidth="sm" fullWidth>
        <form onSubmit={handleSaveEdit}>
          <DialogTitle>Edit Customer</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {editErr && <Alert severity="error">{editErr}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TextField label="Name" value={editName} onChange={(e) => setEditName(e.target.value)} required fullWidth />
              <TextField
                label="Primary Phone"
                value={editPhone}
                onChange={(e) => setEditPhone(formatPhoneInput(e.target.value))}
                slotProps={{ htmlInput: { inputMode: 'tel', maxLength: 12 } }}
                required
                fullWidth
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TextField
                label="Alternate Phone"
                value={editAltPhone}
                onChange={(e) => setEditAltPhone(formatPhoneInput(e.target.value))}
                slotProps={{ htmlInput: { inputMode: 'tel', maxLength: 12 } }}
                fullWidth
              />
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
            </Box>
            <TextField label="Address" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} required fullWidth />
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: editServiceType === 'CABLE' ? '1fr 1fr' : '1fr 1fr 1fr' },
                gap: 2,
              }}
            >
              <TextField
                select
                label="Service Type"
                value={editServiceType}
                onChange={(e) => setEditServiceType(e.target.value as any)}
                fullWidth
              >
                <MenuItem value="WIFI">WiFi Internet</MenuItem>
                <MenuItem value="CABLE">Cable TV</MenuItem>
                <MenuItem value="BOTH">WiFi + Cable</MenuItem>
              </TextField>
              {editServiceType !== 'CABLE' && (
                <TextField
                  label="Package Speed"
                  value={editSpeed}
                  onChange={(e) => setEditSpeed(e.target.value)}
                  required
                  fullWidth
                />
              )}
              <TextField
                label="Monthly Price (PKR)"
                type="number"
                value={editPricePkr}
                onChange={(e) => setEditPricePkr(e.target.value)}
                required
                fullWidth
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
              <TextField
                label="Due Day (1–31)"
                type="number"
                slotProps={{ htmlInput: { min: 1, max: 31 } }}
                value={editDueDay}
                onChange={(e) => setEditDueDay(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Grace Days (opt.)"
                type="number"
                slotProps={{ htmlInput: { min: 0, max: 60 } }}
                value={editGraceDays}
                onChange={(e) => setEditGraceDays(e.target.value)}
                fullWidth
              />
            </Box>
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
        loadUrl={
          receiptPaymentId ? () => triggerReceiptUrl(receiptPaymentId).unwrap() : null
        }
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
