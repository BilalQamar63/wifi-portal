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
import { useNavigate } from '../../lib/navigation';
import {
  useCreateProviderMutation,
  useGetSuperAdminProvidersQuery,
  useUpdateProviderMutation,
} from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone, formatPhoneInput } from '../../lib/utils/phone';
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
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE' | 'SUSPENDED'>('ACTIVE');
  const [formError, setFormError] = useState('');

  const { data, isLoading } = useGetSuperAdminProvidersQuery({
    search,
    status: statusFilter,
    page: page + 1,
    limit: 15,
  });
  const [createProvider, { isLoading: creating }] = useCreateProviderMutation();
  const [updateProvider] = useUpdateProviderMutation();

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    try {
      await createProvider({ name, phone, password, status }).unwrap();
      setCreateOpen(false);
      setName('');
      setPhone('');
      setPassword('');
    } catch (err: any) {
      setFormError(err?.data?.error || 'Failed to create provider');
    }
  };

  const handleStatusToggle = async (p: any) => {
    const nextStatus = p.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await updateProvider({ id: p.id, body: { status: nextStatus } });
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
                      <TableCell align="right">Settlement Billed</TableCell>
                      <TableCell align="right">Settlement Due</TableCell>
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
                          {formatPkr(p.settlementBilledPaisa)}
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
              onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
              slotProps={{ htmlInput: { inputMode: 'tel', maxLength: 12 } }}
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
    </SuperAdminShell>
  );
};
