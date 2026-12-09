import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  Grid,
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
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import { AppShell, type NavItem } from '../../components/layout/AppShell';
import {
  useCollectWorkerCashMutation,
  useGetWorkerCollectionsQuery,
  useGetWorkerCustomerDetailQuery,
  useGetWorkerCustomersQuery,
  useGetWorkerDashboardQuery,
  useGetWorkerHandoversQuery,
  useSubmitWorkerHandoverMutation,
} from '../../store/api/billingApi';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDateTime, formatPeriodLabel } from '../../lib/utils/timezone';

const WORKER_NAV: NavItem[] = [
  { label: 'Dashboard', path: '/worker', icon: <DashboardOutlinedIcon /> },
  { label: 'Assigned Customers', path: '/worker/customers', icon: <PeopleOutlinedIcon /> },
  { label: 'My Collections', path: '/worker/collections', icon: <PaymentsOutlinedIcon /> },
  { label: 'Cash Handovers', path: '/worker/handovers', icon: <AccountBalanceWalletOutlinedIcon /> },
];

const WorkerShell: React.FC<{ title: string; breadcrumbs?: string[]; children: React.ReactNode }> = ({
  title,
  breadcrumbs,
  children,
}) => (
  <AppShell title={title} breadcrumbs={breadcrumbs} navItems={WORKER_NAV}>
    {children}
  </AppShell>
);

export const WorkerDashboardPage: React.FC = () => {
  const { data } = useGetWorkerDashboardQuery();

  return (
    <WorkerShell title="Field Collector Dashboard" breadcrumbs={['Worker', 'Dashboard']}>
      {data && (
        <>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
            Assigned areas:{' '}
            <strong>
              {data.worker.assignedAreas.map((a: any) => a.name).join(', ') || 'None'}
            </strong>
          </Typography>

          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Cash Currently Held"
                value={formatPkr(data.custody.cashHeldPaisa)}
                tone="warning"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Total Cash Collected"
                value={formatPkr(data.custody.verifiedCashCollectedPaisa)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Confirmed Handed Over"
                value={formatPkr(data.custody.confirmedHandoversPaisa)}
                tone="success"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Assigned Customers"
                value={data.assignedCustomersCount}
                tone="info"
              />
            </Grid>
          </Grid>

          <Card>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Recent Cash Collections
              </Typography>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Date</TableCell>
                      <TableCell>Customer</TableCell>
                      <TableCell align="right">Amount</TableCell>
                      <TableCell>Month</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(data.recentCollections || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} align="center">
                          No collections recorded yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      data.recentCollections.map((c: any) => (
                        <TableRow key={c.id}>
                          <TableCell>{formatKarachiDateTime(c.createdAt)}</TableCell>
                          <TableCell>{c.customerName}</TableCell>
                          <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                            {formatPkr(c.amountPaisa)}
                          </TableCell>
                          <TableCell>{c.targetBillingPeriod || 'Auto'}</TableCell>
                          <TableCell><StatusBadge status={c.verificationStatus} /></TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>
            </CardContent>
          </Card>
        </>
      )}
    </WorkerShell>
  );
};

export const WorkerCustomersPage: React.FC = () => {
  const [search, setSearch] = useState('');
  const [areaId, setAreaId] = useState('ALL');
  const { data: dashData } = useGetWorkerDashboardQuery();
  const { data } = useGetWorkerCustomersQuery(
    { search, areaId },
    { refetchOnMountOrArgChange: true }
  );

  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const {
    data: detailData,
    isLoading: loadingDetail,
    isError: detailIsError,
    error: detailError,
    refetch: refetchDetail,
  } = useGetWorkerCustomerDetailQuery(selectedCustomerId!, {
    skip: !selectedCustomerId,
    refetchOnMountOrArgChange: true,
  });
  const [collectCash, { isLoading: collecting }] = useCollectWorkerCashMutation();

  const [collectOpen, setCollectOpen] = useState(false);
  const [amountPkr, setAmountPkr] = useState('');
  const [billingPeriod, setBillingPeriod] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [collectErr, setCollectErr] = useState('');
  const [collectOk, setCollectOk] = useState('');

  const openCollectForm = () => {
    if (!detailData?.customer || detailData.customer.totalOutstandingPaisa <= 0) return;
    const unpaidInv = detailData.invoices.find((i: any) => i.remainingPaisa > 0);
    if (!unpaidInv) return;
    setAmountPkr(String(unpaidInv.remainingPaisa / 100));
    setBillingPeriod(unpaidInv.billingPeriod);
    setNotes('');
    setCollectErr('');
    setCollectOk('');
    setIdempotencyKey(`cash-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    setCollectOpen(true);
  };

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerId) return;
    setCollectErr('');
    const amountPaisa = Math.round(Number(amountPkr) * 100);
    if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) {
      setCollectErr('Enter a valid payment amount.');
      return;
    }
    if (amountPaisa > (detailData?.customer?.totalOutstandingPaisa || 0)) {
      setCollectErr(
        `Amount cannot exceed the outstanding balance of ${formatPkr(detailData?.customer?.totalOutstandingPaisa || 0)}.`
      );
      return;
    }
    try {
      await collectCash({
        customerId: selectedCustomerId,
        amountPkr: Number(amountPkr),
        billingPeriod,
        notes,
        idempotencyKey,
      }).unwrap();
      setCollectOpen(false);
      setCollectOk('Cash collection recorded and customer balance updated.');
    } catch (err: any) {
      setCollectErr(err?.data?.error || 'Failed to record cash collection');
    }
  };

  return (
    <WorkerShell title="Assigned Customers" breadcrumbs={['Worker', 'Customers']}>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2.5, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="Search customer name, phone, address..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 240, flex: 1, maxWidth: 360 }}
        />
        <TextField
          select
          size="small"
          label="Area"
          value={areaId}
          onChange={(e) => setAreaId(e.target.value)}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value="ALL">All Assigned Areas</MenuItem>
          {(dashData?.worker?.assignedAreas || []).map((a: any) => (
            <MenuItem key={a.id} value={a.id}>
              {a.name}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Customer</TableCell>
                  <TableCell>Area & Address</TableCell>
                  <TableCell>Package</TableCell>
                  <TableCell align="right">Outstanding</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.customers || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} align="center" sx={{ py: 4 }}>
                      No assigned customers found.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data?.customers || []).map((c: any) => (
                    <TableRow key={c.id} hover>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.name}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatDisplayPhone(c.phone)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2">{c.areaName}</Typography>
                        <Typography variant="caption" color="text.secondary">{c.address}</Typography>
                      </TableCell>
                      <TableCell>
                        {c.packageSpeed} ({formatPkr(c.monthlyPricePaisa)})
                      </TableCell>
                      <TableCell
                        align="right"
                        className="tabular-nums"
                        sx={{ fontWeight: 700, color: c.outstandingPaisa > 0 ? '#B91C1C' : '#15803D' }}
                      >
                        {formatPkr(c.outstandingPaisa)}
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant="contained"
                          onClick={() => {
                            setCollectOk('');
                            setSelectedCustomerId(c.id);
                          }}
                        >
                          {c.outstandingPaisa > 0 ? 'Open & Collect' : 'View Bills'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      {/* Customer Billing & Collect Cash Drawer */}
      <Drawer
        anchor="right"
        open={Boolean(selectedCustomerId)}
        onClose={() => setSelectedCustomerId(null)}
        slotProps={{ paper: { sx: { width: { xs: '100%', sm: 460 }, p: 3 } } }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {detailData?.customer?.name || 'Customer Details'}
            </Typography>
            <Button onClick={() => setSelectedCustomerId(null)}>Close</Button>
          </Box>

          {loadingDetail && !detailData && (
            <Box sx={{ display: 'grid', placeItems: 'center', gap: 1, py: 6 }}>
              <CircularProgress size={28} />
              <Typography variant="body2" color="text.secondary">
                Loading customer billing details...
              </Typography>
            </Box>
          )}

          {detailIsError && !detailData && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" size="small" onClick={() => refetchDetail()}>
                  Retry
                </Button>
              }
            >
              {(detailError as any)?.data?.error ||
                (detailError as any)?.error ||
                'Could not load this customer. Please retry.'}
            </Alert>
          )}

          {!loadingDetail && !detailIsError && !detailData && (
            <Alert severity="warning">No billing details were returned for this customer.</Alert>
          )}

        {detailData && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {collectOk && <Alert severity="success">{collectOk}</Alert>}

            <Box
              sx={{
                p: 2,
                borderRadius: 2,
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
              }}
            >
              <Typography variant="body2" color="text.secondary">
                {formatDisplayPhone(detailData.customer.phone)} · {detailData.customer.areaName}
              </Typography>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                {detailData.customer.address}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Current Total Outstanding
              </Typography>
              <Typography variant="h5" className="tabular-nums" color="error.main" sx={{ fontWeight: 700 }}>
                {formatPkr(detailData.customer.totalOutstandingPaisa)}
              </Typography>
            </Box>

            {detailData.customer.totalOutstandingPaisa > 0 ? (
              <Button variant="contained" size="large" onClick={openCollectForm}>
                Collect Cash
              </Button>
            ) : (
              <Alert severity="success">All monthly bills are paid. No cash collection is due.</Alert>
            )}

            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              Monthly Bills
            </Typography>
            <TableContainer sx={{ border: '1px solid #E2E8F0', borderRadius: 1 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Month</TableCell>
                    <TableCell align="right">Bill</TableCell>
                    <TableCell align="right">Remaining</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {detailData.invoices.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} align="center">
                        No monthly bills found for this customer.
                      </TableCell>
                    </TableRow>
                  ) : detailData.invoices.map((inv: any) => (
                    <TableRow key={inv.id}>
                      <TableCell>{formatPeriodLabel(inv.billingPeriod)}</TableCell>
                      <TableCell align="right" className="tabular-nums">{formatPkr(inv.amountDuePaisa)}</TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 600 }}>
                        {formatPkr(inv.remainingPaisa)}
                      </TableCell>
                      <TableCell><StatusBadge status={inv.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}
        </Box>
      </Drawer>

      {/* Collect Cash Modal */}
      <Dialog open={collectOpen} onClose={() => setCollectOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleCollectSubmit}>
          <DialogTitle>Collect Cash Payment</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {collectErr && <Alert severity="error">{collectErr}</Alert>}
            <Typography variant="body2">
              Customer: <strong>{detailData?.customer?.name}</strong>
            </Typography>
            <TextField
              label="Amount Received (PKR)"
              type="number"
              value={amountPkr}
              onChange={(e) => setAmountPkr(e.target.value)}
              slotProps={{
                htmlInput: {
                  min: 0.01,
                  max: (detailData?.customer?.totalOutstandingPaisa || 0) / 100,
                  step: 0.01,
                },
              }}
              required
              fullWidth
            />
            <TextField
              select
              label="Allocate To Month"
              value={billingPeriod}
              onChange={(e) => setBillingPeriod(e.target.value)}
              fullWidth
            >
              <MenuItem value="">Auto (Oldest Unpaid First)</MenuItem>
              {(detailData?.invoices || [])
                .filter((inv: any) => inv.remainingPaisa > 0)
                .map((inv: any) => (
                  <MenuItem key={inv.id} value={inv.billingPeriod}>
                    {formatPeriodLabel(inv.billingPeriod)} (Remaining: {formatPkr(inv.remainingPaisa)})
                  </MenuItem>
                ))}
            </TextField>
            <TextField
              label="Collection Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCollectOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" color="success" disabled={collecting}>
              {collecting ? 'Recording...' : 'Confirm Cash Collected'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </WorkerShell>
  );
};

export const WorkerCollectionsPage: React.FC = () => {
  const { data } = useGetWorkerCollectionsQuery();

  return (
    <WorkerShell title="My Cash Collections" breadcrumbs={['Worker', 'Collections']}>
      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Customer</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Month</TableCell>
                  <TableCell>Notes</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.collections || []).map((c: any) => (
                  <TableRow key={c.id}>
                    <TableCell>{formatKarachiDateTime(c.createdAt)}</TableCell>
                    <TableCell>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{c.customerName}</Typography>
                      <Typography variant="caption" color="text.secondary">{formatDisplayPhone(c.customerPhone)}</Typography>
                    </TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                      {formatPkr(c.amountPaisa)}
                    </TableCell>
                    <TableCell>{c.targetBillingPeriod || 'Auto'}</TableCell>
                    <TableCell>{c.notes || '—'}</TableCell>
                    <TableCell><StatusBadge status={c.verificationStatus} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </WorkerShell>
  );
};

export const WorkerHandoversPage: React.FC = () => {
  const { data } = useGetWorkerHandoversQuery();
  const [submitHandover, { isLoading: submitting }] = useSubmitWorkerHandoverMutation();

  const [open, setOpen] = useState(false);
  const [amountPkr, setAmountPkr] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await submitHandover({ amountPkr: Number(amountPkr), notes }).unwrap();
      setOpen(false);
      setAmountPkr('');
      setNotes('');
    } catch (e2: any) {
      setErr(e2?.data?.error || 'Handover failed');
    }
  };

  const custody = data?.custody;

  return (
    <WorkerShell title="Cash Handovers" breadcrumbs={['Worker', 'Cash Handovers']}>
      {custody && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
          <Grid container spacing={2} sx={{ flex: 1 }}>
            <Grid size={{ xs: 12, sm: 4 }}>
              <KpiCard title="Cash Currently Held" value={formatPkr(custody.cashHeldPaisa)} tone="warning" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <KpiCard title="Pending Confirmation" value={formatPkr(custody.pendingHandoversPaisa)} tone="info" />
            </Grid>
            <Grid size={{ xs: 12, sm: 4 }}>
              <KpiCard title="Available to Handover" value={formatPkr(custody.availableToHandoverPaisa)} tone="success" />
            </Grid>
          </Grid>
          <Button
            variant="contained"
            disabled={custody.availableToHandoverPaisa <= 0}
            onClick={() => {
              setAmountPkr(String(custody.availableToHandoverPaisa / 100));
              setErr('');
              setOpen(true);
            }}
          >
            Submit Cash Handover
          </Button>
        </Box>
      )}

      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Submitted</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Notes</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell>Resolution</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.handovers || []).map((h: any) => (
                  <TableRow key={h.id}>
                    <TableCell>{formatKarachiDateTime(h.submittedAt)}</TableCell>
                    <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                      {formatPkr(h.amountPaisa)}
                    </TableCell>
                    <TableCell>{h.notes || '—'}</TableCell>
                    <TableCell><StatusBadge status={h.status} /></TableCell>
                    <TableCell>
                      {h.rejectionReason || (h.confirmedAt ? formatKarachiDateTime(h.confirmedAt) : 'Awaiting provider')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleSubmit}>
          <DialogTitle>Submit Cash Handover</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {err && <Alert severity="error">{err}</Alert>}
            <TextField
              label="Handover Amount (PKR)"
              type="number"
              value={amountPkr}
              onChange={(e) => setAmountPkr(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Notes (optional)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Handover'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </WorkerShell>
  );
};
