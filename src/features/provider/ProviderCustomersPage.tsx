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
  Divider,
  MenuItem,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import LinkOutlinedIcon from '@mui/icons-material/LinkOutlined';
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined';
import { useNavigate } from '../../lib/navigation';
import {
  useCreateCustomerMutation,
  useGenerateCustomerPortalLinkMutation,
  useGetProviderAreasQuery,
  useGetProviderCustomersQuery,
  useGetProviderWorkersQuery,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import {
  computeCustomerCycleDates,
  formatBillingDateRange,
  formatKarachiDate,
} from '../../lib/utils/timezone';

export const ProviderCustomersPage: React.FC = () => {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [areaId, setAreaId] = useState('ALL');
  const [workerId, setWorkerId] = useState('ALL');
  const [billStatus, setBillStatus] = useState('ALL');
  const [status, setStatus] = useState('ALL');
  const [page, setPage] = useState(0);

  const todayIso = new Date().toISOString().slice(0, 10);
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [alternatePhone, setAlternatePhone] = useState('');
  const [address, setAddress] = useState('');
  const [formAreaId, setFormAreaId] = useState('');
  const [serviceType, setServiceType] = useState<'WIFI' | 'CABLE' | 'BOTH'>('WIFI');
  const [packageSpeed, setPackageSpeed] = useState('20 Mbps Fiber');
  const [monthlyPricePkr, setMonthlyPricePkr] = useState('2000');
  const [billingStartDate, setBillingStartDate] = useState(todayIso);
  const [billingCycleAnchorDay, setBillingCycleAnchorDay] = useState(
    String(Number(todayIso.slice(8, 10)) || 1)
  );
  const [dueDay, setDueDay] = useState('15');
  const [assignedWorkerId, setAssignedWorkerId] = useState('');
  const [formErr, setFormErr] = useState('');

  const [portalLinkUrl, setPortalLinkUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const { data, isLoading } = useGetProviderCustomersQuery({
    search,
    areaId,
    workerId,
    billStatus,
    status,
    page: page + 1,
    limit: 20,
  });
  const { data: areasData } = useGetProviderAreasQuery();
  const { data: workersData } = useGetProviderWorkersQuery();
  const [createCustomer, { isLoading: creating }] = useCreateCustomerMutation();
  const [generateLink] = useGenerateCustomerPortalLinkMutation();

  const cyclePreview = useMemo(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(billingStartDate)) return null;
    try {
      return computeCustomerCycleDates({
        billingPeriod: billingStartDate.slice(0, 7),
        anchorDay: Number(billingCycleAnchorDay) || 1,
        billingStartDate,
        dueDay: Number(dueDay) || 15,
      });
    } catch {
      return null;
    }
  }, [billingStartDate, billingCycleAnchorDay, dueDay]);

  const handleStartDateChange = (nextDate: string) => {
    setBillingStartDate(nextDate);
    if (/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      const dayNum = Number(nextDate.slice(8, 10));
      if (dayNum >= 1 && dayNum <= 31) {
        setBillingCycleAnchorDay(String(dayNum));
      }
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr('');
    try {
      const res = await createCustomer({
        name,
        phone,
        alternatePhone,
        address,
        areaId: formAreaId,
        serviceType,
        packageSpeed: serviceType === 'CABLE' ? 'Cable TV' : packageSpeed,
        monthlyPricePkr: Number(monthlyPricePkr),
        billingStartDate,
        billingCycleAnchorDay: Number(billingCycleAnchorDay),
        dueDay: Number(dueDay),
        assignedWorkerIds: assignedWorkerId ? [assignedWorkerId] : [],
        status: 'ACTIVE',
      }).unwrap();

      setCreateOpen(false);
      setName('');
      setPhone('');
      setAlternatePhone('');
      setAddress('');
      setAssignedWorkerId('');
      if (res.portalToken) {
        setPortalLinkUrl(`${window.location.origin}/pay/${res.portalToken}`);
        setCopied(false);
      }
    } catch (err: any) {
      setFormErr(err?.data?.error || 'Failed to create customer');
    }
  };

  const handleGenerateLink = async (customerId: string) => {
    const res = await generateLink(customerId).unwrap();
    setPortalLinkUrl(`${window.location.origin}/pay/${res.portalToken}`);
    setCopied(false);
  };

  const handleCopy = async () => {
    if (!portalLinkUrl) return;
    await navigator.clipboard.writeText(portalLinkUrl);
    setCopied(true);
  };

  const areas = areasData?.areas || [];
  const workers = workersData?.workers || [];

  return (
    <ProviderShell title="Customers" breadcrumbs={['Provider', 'Customers']}>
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
        <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', flex: 1 }}>
          <TextField
            size="small"
            placeholder="Search name, phone, address..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 220 }}
          />
          <TextField
            select
            size="small"
            label="Area"
            value={areaId}
            onChange={(e) => {
              setAreaId(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 160 }}
          >
            <MenuItem value="ALL">All Areas</MenuItem>
            {areas.map((a: any) => (
              <MenuItem key={a.id} value={a.id}>
                {a.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Worker"
            value={workerId}
            onChange={(e) => {
              setWorkerId(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 150 }}
          >
            <MenuItem value="ALL">All Workers</MenuItem>
            {workers.map((w: any) => (
              <MenuItem key={w.id} value={w.id}>
                {w.name}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Month Bill"
            value={billStatus}
            onChange={(e) => {
              setBillStatus(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 145 }}
          >
            <MenuItem value="ALL">All Bills</MenuItem>
            <MenuItem value="PAID">Paid</MenuItem>
            <MenuItem value="PARTIAL">Partially Paid</MenuItem>
            <MenuItem value="PENDING">Pending</MenuItem>
            <MenuItem value="OVERDUE">Overdue</MenuItem>
          </TextField>
          <TextField
            select
            size="small"
            label="Account"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 130 }}
          >
            <MenuItem value="ALL">All</MenuItem>
            <MenuItem value="ACTIVE">Active</MenuItem>
            <MenuItem value="INACTIVE">Inactive</MenuItem>
            <MenuItem value="SUSPENDED">Suspended</MenuItem>
          </TextField>
        </Box>

        <Button
          variant="contained"
          startIcon={<AddOutlinedIcon />}
          onClick={() => {
            setFormAreaId(areas[0]?.id || '');
            setFormErr('');
            setCreateOpen(true);
          }}
        >
          Add Customer
        </Button>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          {!isLoading && (!data?.customers || data.customers.length === 0) ? (
            <Box sx={{ p: 3 }}>
              <EmptyState
                title="No customers match your filters"
                description="Add subscribers with their monthly package speed, PKR rate, and area."
                actionLabel="Add Customer"
                onAction={() => setCreateOpen(true)}
              />
            </Box>
          ) : (
            <>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Customer</TableCell>
                      <TableCell>Area</TableCell>
                      <TableCell>Package</TableCell>
                      <TableCell>Cycle</TableCell>
                      <TableCell align="right">Monthly</TableCell>
                      <TableCell align="right">Outstanding</TableCell>
                      <TableCell>Last Payment</TableCell>
                      <TableCell>Current Bill</TableCell>
                      <TableCell>Worker</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(data?.customers || []).map((c: any) => (
                      <TableRow key={c.id} hover>
                        <TableCell>
                          <Button
                            size="small"
                            sx={{ p: 0, minWidth: 0, justifyContent: 'flex-start', textAlign: 'left', fontWeight: 700 }}
                            onClick={() => navigate(`/provider/customers/${c.id}`)}
                          >
                            {c.name}
                          </Button>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} className="tabular-nums">
                            {formatDisplayPhone(c.phone)}
                          </Typography>
                        </TableCell>
                        <TableCell>{c.areaName}</TableCell>
                        <TableCell>{c.packageSpeed}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          Day {c.billingCycleAnchorDay || 1}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums">
                          {formatPkr(c.monthlyPricePaisa)}
                        </TableCell>
                        <TableCell
                          align="right"
                          className="tabular-nums"
                          sx={{
                            fontWeight: 700,
                            color: c.currentOutstandingPaisa > 0 ? '#B91C1C' : '#15803D',
                          }}
                        >
                          {formatPkr(c.currentOutstandingPaisa)}
                        </TableCell>
                        <TableCell>
                          {c.lastPaymentAt ? formatKarachiDate(c.lastPaymentAt) : '—'}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={c.currentMonthBillStatus} />
                        </TableCell>
                        <TableCell>{c.assignedWorkerName}</TableCell>
                        <TableCell>
                          <StatusBadge status={c.status} />
                        </TableCell>
                        <TableCell align="right">
                          <Box sx={{ display: 'inline-flex', gap: 0.5 }}>
                            <Button
                              size="small"
                              variant="outlined"
                              onClick={() => navigate(`/provider/customers/${c.id}`)}
                            >
                              Profile
                            </Button>
                            <Button
                              size="small"
                              startIcon={<LinkOutlinedIcon fontSize="small" />}
                              onClick={() => handleGenerateLink(c.id)}
                            >
                              Pay Link
                            </Button>
                          </Box>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <TablePagination
                component="div"
                count={data?.total || 0}
                page={page}
                onPageChange={(_e, next) => setPage(next)}
                rowsPerPage={20}
                rowsPerPageOptions={[20]}
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* Structured 4-Section Create Customer Modal */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="md" fullWidth>
        <form onSubmit={handleCreate}>
          <DialogTitle>Add New Customer</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, pt: 1 }}>
            {formErr && <Alert severity="error">{formErr}</Alert>}

            {/* 1. Personal Information */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }}>
              01. Personal & Location Information
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr 1fr' }, gap: 2 }}>
              <TextField
                label="Customer Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Primary Phone"
                placeholder="0333-1234567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Alternate Phone (optional)"
                placeholder="0300-1234567"
                value={alternatePhone}
                onChange={(e) => setAlternatePhone(e.target.value)}
                fullWidth
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '2fr 1fr' }, gap: 2 }}>
              <TextField
                label="Street Address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                required
                fullWidth
              />
              <TextField
                select
                label="Area"
                value={formAreaId}
                onChange={(e) => setFormAreaId(e.target.value)}
                required
                fullWidth
              >
                {areas.map((a: any) => (
                  <MenuItem key={a.id} value={a.id}>
                    {a.name}
                  </MenuItem>
                ))}
              </TextField>
            </Box>

            <Divider />

            {/* 2. Service Information */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }}>
              02. Service & Package
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: serviceType === 'CABLE' ? '1fr 1fr' : '1fr 1fr 1fr' },
                gap: 2,
              }}
            >
              <TextField
                select
                label="Service Type"
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value as any)}
                fullWidth
              >
                <MenuItem value="WIFI">WiFi Internet</MenuItem>
                <MenuItem value="CABLE">Cable TV</MenuItem>
                <MenuItem value="BOTH">WiFi + Cable</MenuItem>
              </TextField>
              {serviceType !== 'CABLE' && (
                <TextField
                  label="Package / Speed"
                  value={packageSpeed}
                  onChange={(e) => setPackageSpeed(e.target.value)}
                  required
                  fullWidth
                />
              )}
              <TextField
                label="Monthly Price (PKR)"
                type="number"
                value={monthlyPricePkr}
                onChange={(e) => setMonthlyPricePkr(e.target.value)}
                required
                fullWidth
              />
            </Box>

            <Divider />

            {/* 3. Billing Cycle Configuration */}
            <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }}>
              03. Billing Cycle Configuration
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(4, 1fr)' }, gap: 2 }}>
              <TextField
                label="Billing Start Date"
                type="date"
                value={billingStartDate}
                onChange={(e) => handleStartDateChange(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
                required
                fullWidth
              />
              <TextField
                label="Cycle Anchor Day (1–31)"
                type="number"
                slotProps={{ htmlInput: { min: 1, max: 31 } }}
                value={billingCycleAnchorDay}
                onChange={(e) => setBillingCycleAnchorDay(e.target.value)}
                required
                fullWidth
              />
              <TextField
                label="Due Day (1–31)"
                type="number"
                slotProps={{ htmlInput: { min: 1, max: 31 } }}
                value={dueDay}
                onChange={(e) => setDueDay(e.target.value)}
                required
                fullWidth
              />
              <TextField
                select
                label="Assigned Worker"
                value={assignedWorkerId}
                onChange={(e) => setAssignedWorkerId(e.target.value)}
                fullWidth
              >
                <MenuItem value="">Area Default</MenuItem>
                {workers.map((w: any) => (
                  <MenuItem key={w.id} value={w.id}>
                    {w.name}
                  </MenuItem>
                ))}
              </TextField>
            </Box>

            {/* 4. Live Configuration Summary */}
            <Box
              sx={{
                p: 1.75,
                borderRadius: '8px',
                border: '1px solid #CBD5E1',
                backgroundColor: '#F8FAFC',
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F172A', display: 'block', mb: 0.5 }}>
                04. Configuration Summary
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {name || 'Subscriber'} · {serviceType !== 'CABLE' ? `${packageSpeed} · ` : ''}
                {formatPkr(Math.round((Number(monthlyPricePkr) || 0) * 100))}/mo ·
                Cycle Anchor Day <strong>{billingCycleAnchorDay}</strong>
                {cyclePreview && (
                  <>
                    {' '}· Initial Cycle: <strong>{formatBillingDateRange(cyclePreview.periodStartDate, cyclePreview.periodEndDate, { includeYear: 'always' })}</strong> · Due <strong>{formatKarachiDate(cyclePreview.dueDate)}</strong>
                  </>
                )}
              </Typography>
            </Box>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating}>
              {creating ? 'Creating...' : 'Create Customer'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Private Portal Link Modal */}
      <Dialog open={Boolean(portalLinkUrl)} onClose={() => setPortalLinkUrl(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Private Customer Payment Link</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          <Alert severity="info">
            Share this private URL with the customer. Only a cryptographic hash is stored in the database—regenerating replaces any previous link.
          </Alert>
          <TextField
            value={portalLinkUrl || ''}
            slotProps={{ input: { readOnly: true } }}
            fullWidth
            size="small"
          />
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <Button
              variant="contained"
              startIcon={<ContentCopyOutlinedIcon />}
              onClick={handleCopy}
            >
              {copied ? 'Copied!' : 'Copy Payment Link'}
            </Button>
            {portalLinkUrl && (
              <Button
                variant="outlined"
                startIcon={<OpenInNewOutlinedIcon />}
                onClick={() => {
                  const path = new URL(portalLinkUrl).pathname;
                  setPortalLinkUrl(null);
                  navigate(path);
                }}
              >
                Open Portal Preview
              </Button>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPortalLinkUrl(null)}>Done</Button>
        </DialogActions>
      </Dialog>
    </ProviderShell>
  );
};
