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
  TablePagination,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import { useNavigate } from 'react-router-dom';
import {
  useCreateProviderMutation,
  useGetSuperAdminProvidersQuery,
  useUpdateProviderMutation,
} from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDate } from '../../lib/utils/timezone';

export const SuperAdminProvidersPage: React.FC = () => {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [page, setPage] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [monthlySoftwareFeePkr, setMonthlySoftwareFeePkr] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [formError, setFormError] = useState('');
  const [feeEditTarget, setFeeEditTarget] = useState<any>(null);
  const [feeEditPkr, setFeeEditPkr] = useState('');
  const [feeEditError, setFeeEditError] = useState('');

  const { data, isLoading } = useGetSuperAdminProvidersQuery({
    search,
    status: statusFilter,
    page: page + 1,
    limit: 15,
  });
  const [createProvider, { isLoading: creating }] = useCreateProviderMutation();
  const [updateProvider, { isLoading: updatingFee }] = useUpdateProviderMutation();

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      await createProvider({
        name,
        phone,
        password,
        status,
        monthlySoftwareFeePkr: Number(monthlySoftwareFeePkr),
      }).unwrap();
      setCreateOpen(false);
      setName('');
      setPhone('');
      setPassword('');
      setMonthlySoftwareFeePkr('');
    } catch (err: any) {
      setFormError(err?.data?.error || 'Failed to create provider');
    }
  };

  const handleStatusToggle = async (p: any) => {
    const nextStatus = p.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await updateProvider({ id: p.id, body: { status: nextStatus } });
  };

  const handleFeeUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feeEditTarget) return;
    setFeeEditError('');
    try {
      await updateProvider({
        id: feeEditTarget.id,
        body: { monthlySoftwareFeePkr: Number(feeEditPkr) },
      }).unwrap();
      setFeeEditTarget(null);
    } catch (err: any) {
      setFeeEditError(err?.data?.error || 'Failed to update monthly software fee');
    }
  };

  return (
    <SuperAdminShell title="Providers" breadcrumbs={['Super Admin', 'Providers']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', flex: 1 }}>
          <TextField
            size="small"
            placeholder="Search provider name or phone..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 240 }}
          />
          <TextField
            select
            size="small"
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(0);
            }}
            sx={{ minWidth: 150 }}
          >
            <MenuItem value="ALL">All Statuses</MenuItem>
            <MenuItem value="ACTIVE">Active</MenuItem>
            <MenuItem value="SUSPENDED">Suspended</MenuItem>
            <MenuItem value="INACTIVE">Inactive</MenuItem>
          </TextField>
        </Box>
        <Button
          variant="contained"
          startIcon={<AddOutlinedIcon />}
          onClick={() => setCreateOpen(true)}
        >
          Add Provider
        </Button>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          {!isLoading && (!data?.providers || data.providers.length === 0) ? (
            <Box sx={{ p: 3 }}>
              <EmptyState
                title="No providers found"
                description="Register an ISP or Cable TV provider to start managing areas, billing, and settlements."
                actionLabel="Add Provider"
                onAction={() => setCreateOpen(true)}
              />
            </Box>
          ) : (
            <>
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Provider Name</TableCell>
                      <TableCell>Phone</TableCell>
                      <TableCell align="right">Customers</TableCell>
                      <TableCell align="right">Workers</TableCell>
                      <TableCell align="right">Monthly Software Fee</TableCell>
                      <TableCell align="right">Paid This Month</TableCell>
                      <TableCell align="right">Due This Month</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Created</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(data?.providers || []).map((p: any) => (
                      <TableRow key={p.id} hover>
                        <TableCell sx={{ fontWeight: 600 }}>{p.name}</TableCell>
                        <TableCell className="tabular-nums">{formatDisplayPhone(p.phone)}</TableCell>
                        <TableCell align="right" className="tabular-nums">{p.totalCustomers}</TableCell>
                        <TableCell align="right" className="tabular-nums">{p.totalWorkers}</TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ color: '#0F172A', fontWeight: 600 }}>
                          {p.monthlySoftwareFeePaisa == null
                            ? 'Not set'
                            : formatPkr(p.monthlySoftwareFeePaisa)}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                          {formatPkr(p.settlementPaidPaisa)}
                        </TableCell>
                        <TableCell align="right" className="tabular-nums" sx={{ color: '#B45309' }}>
                          {formatPkr(p.settlementOutstandingPaisa)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={p.status} />
                        </TableCell>
                        <TableCell>{formatKarachiDate(p.createdAt)}</TableCell>
                        <TableCell align="right">
                          <Box sx={{ display: 'inline-flex', gap: 1 }}>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<VisibilityOutlinedIcon fontSize="small" />}
                              onClick={() => navigate(`/superadmin/providers/${p.id}`)}
                            >
                              Stats
                            </Button>
                            <Button
                              size="small"
                              onClick={() => {
                                setFeeEditTarget(p);
                                setFeeEditPkr(
                                  p.monthlySoftwareFeePaisa == null
                                    ? ''
                                    : String(p.monthlySoftwareFeePaisa / 100)
                                );
                              }}
                            >
                              {p.monthlySoftwareFeePaisa == null ? 'Set Fee' : 'Edit Fee'}
                            </Button>
                            <Button
                              size="small"
                              color={p.status === 'ACTIVE' ? 'error' : 'success'}
                              onClick={() => handleStatusToggle(p)}
                            >
                              {p.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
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
                onPageChange={(_e, nextPage) => setPage(nextPage)}
                rowsPerPage={15}
                rowsPerPageOptions={[15]}
              />
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <form onSubmit={handleCreate}>
          <DialogTitle>Create New Provider</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {formError && <Alert severity="error">{formError}</Alert>}
            <TextField
              label="Provider Name"
              placeholder="e.g., SkyNet Broadband Multan"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Admin Phone Number"
              placeholder="0300-1234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Initial Login Password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Negotiated Monthly Software Fee (PKR)"
              type="number"
              value={monthlySoftwareFeePkr}
              onChange={(e) => setMonthlySoftwareFeePkr(e.target.value)}
              slotProps={{ htmlInput: { min: 0.01, step: 0.01 } }}
              required
              fullWidth
            />
            <Typography variant="caption" color="text.secondary">
              Active providers are invoiced automatically for the current month, due on the 25th.
            </Typography>
            <TextField
              select
              label="Account Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              fullWidth
            >
              <MenuItem value="ACTIVE">Active</MenuItem>
              <MenuItem value="INACTIVE">Inactive</MenuItem>
              <MenuItem value="SUSPENDED">Suspended</MenuItem>
            </TextField>
            <Typography variant="caption" color="text.secondary">
              A separate Provider Admin login account will be created automatically. Providers configure their own operating areas, customers, and billing privately.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating}>
              {creating ? 'Creating...' : 'Create Provider'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(feeEditTarget)}
        onClose={() => setFeeEditTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <form onSubmit={handleFeeUpdate}>
          <DialogTitle>
            {feeEditTarget?.monthlySoftwareFeePaisa == null ? 'Set' : 'Edit'} Monthly Software Fee
          </DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {feeEditError && <Alert severity="error">{feeEditError}</Alert>}
            <Typography variant="body2" color="text.secondary">
              {feeEditTarget?.name}
            </Typography>
            <TextField
              label="Negotiated Monthly Software Fee (PKR)"
              type="number"
              value={feeEditPkr}
              onChange={(e) => setFeeEditPkr(e.target.value)}
              slotProps={{ htmlInput: { min: 0.01, step: 0.01 } }}
              required
              fullWidth
            />
            <Typography variant="caption" color="text.secondary">
              If this month's invoice has already been issued, the new fee applies next month.
            </Typography>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setFeeEditTarget(null)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={updatingFee}>
              {updatingFee ? 'Saving...' : 'Save Fee'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </SuperAdminShell>
  );
};
