import React, { useState } from 'react';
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
  Drawer,
  FormControl,
  InputLabel,
  ListItemText,
  MenuItem,
  OutlinedInput,
  Select,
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
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import {
  useCreateWorkerMutation,
  useGetProviderAreasQuery,
  useGetProviderWorkersQuery,
  useGetWorkerHistoryQuery,
  useUpdateWorkerMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone, formatPhoneInput } from '../../lib/utils/phone';
import { formatKarachiDateTime } from '../../lib/utils/timezone';

export const ProviderWorkersPage: React.FC = () => {
  const { data, isLoading } = useGetProviderWorkersQuery();
  const { data: areasData } = useGetProviderAreasQuery();
  const [createWorker, { isLoading: creating }] = useCreateWorkerMutation();
  const [updateWorker, { isLoading: updating }] = useUpdateWorkerMutation();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<any>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [assignedAreaIds, setAssignedAreaIds] = useState<string[]>([]);
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [errMsg, setErrMsg] = useState('');

  const [historyWorkerId, setHistoryWorkerId] = useState<string | null>(null);
  const { data: historyData } = useGetWorkerHistoryQuery(historyWorkerId!, {
    skip: !historyWorkerId,
  });

  const openCreate = () => {
    setEditingWorker(null);
    setName('');
    setPhone('');
    setPassword('');
    setAssignedAreaIds([]);
    setStatus('ACTIVE');
    setErrMsg('');
    setModalOpen(true);
  };

  const openEdit = (w: any) => {
    setEditingWorker(w);
    setName(w.name);
    setPhone(formatDisplayPhone(w.phone));
    setPassword('');
    setAssignedAreaIds(w.assignedAreaIds || []);
    setStatus(w.status);
    setErrMsg('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      if (editingWorker) {
        const body: any = { name, phone, assignedAreaIds, status };
        if (password.trim()) body.newPassword = password.trim();
        await updateWorker({ id: editingWorker.id, body }).unwrap();
      } else {
        await createWorker({ name, phone, password, assignedAreaIds, status }).unwrap();
      }
      setModalOpen(false);
    } catch (err: any) {
      setErrMsg(err?.data?.error || 'Failed to save worker');
    }
  };

  const areas = areasData?.areas || [];

  return (
    <ProviderShell title="Collection Workers" breadcrumbs={['Provider', 'Workers']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Manage field collectors, assign operating areas, and monitor cash held before handover.
        </Typography>
        <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate}>
          Add Worker
        </Button>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          {!isLoading && (!data?.workers || data.workers.length === 0) ? (
            <Box sx={{ p: 3 }}>
              <EmptyState
                title="No collection workers yet"
                description="Create field collector accounts and assign them to areas."
                actionLabel="Add Worker"
                onAction={openCreate}
              />
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Worker Name</TableCell>
                    <TableCell>Phone</TableCell>
                    <TableCell>Assigned Areas</TableCell>
                    <TableCell align="right">Customers</TableCell>
                    <TableCell align="right">Month Cash</TableCell>
                    <TableCell align="right">Cash Held</TableCell>
                    <TableCell align="right">Handed Over</TableCell>
                    <TableCell>Last Activity</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(data?.workers || []).map((w: any) => (
                    <TableRow key={w.id} hover>
                      <TableCell sx={{ fontWeight: 600 }}>{w.name}</TableCell>
                      <TableCell className="tabular-nums">{formatDisplayPhone(w.phone)}</TableCell>
                      <TableCell>
                        {w.assignedAreas.length > 0
                          ? w.assignedAreas.map((a: any) => a.name).join(', ')
                          : 'None'}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">{w.assignedCustomersCount}</TableCell>
                      <TableCell align="right" className="tabular-nums">
                        {formatPkr(w.monthlyCashCollectionsPaisa)}
                      </TableCell>
                      <TableCell
                        align="right"
                        className="tabular-nums"
                        sx={{ fontWeight: 700, color: w.cashHeldPaisa > 0 ? '#B45309' : '#0F172A' }}
                      >
                        {formatPkr(w.cashHeldPaisa)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                        {formatPkr(w.cashHandedOverPaisa)}
                      </TableCell>
                      <TableCell>
                        {w.lastActivityAt ? formatKarachiDateTime(w.lastActivityAt) : '—'}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={w.status} />
                      </TableCell>
                      <TableCell align="right">
                        <Box sx={{ display: 'inline-flex', gap: 0.75 }}>
                          <Button
                            size="small"
                            startIcon={<HistoryOutlinedIcon fontSize="small" />}
                            onClick={() => setHistoryWorkerId(w.id)}
                          >
                            History
                          </Button>
                          <Button
                            size="small"
                            startIcon={<EditOutlinedIcon fontSize="small" />}
                            onClick={() => openEdit(w)}
                          >
                            Edit
                          </Button>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      {/* Create / Edit Worker Dialog */}
      <Dialog open={modalOpen} onClose={() => setModalOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleSubmit}>
          <DialogTitle>{editingWorker ? 'Edit Worker' : 'Create Worker Account'}</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {errMsg && <Alert severity="error">{errMsg}</Alert>}
            <TextField
              label="Full Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Phone Number"
              placeholder="0321-1110001"
              value={phone}
              onChange={(e) => setPhone(formatPhoneInput(e.target.value))}
              slotProps={{ htmlInput: { inputMode: 'tel', maxLength: 12 } }}
              required
              fullWidth
            />
            <TextField
              label={editingWorker ? 'Reset Password (optional)' : 'Password (min 6 chars)'}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required={!editingWorker}
              fullWidth
            />
            <FormControl fullWidth>
              <InputLabel id="worker-areas-label">Assigned Areas</InputLabel>
              <Select
                labelId="worker-areas-label"
                multiple
                value={assignedAreaIds}
                onChange={(e) =>
                  setAssignedAreaIds(
                    typeof e.target.value === 'string'
                      ? e.target.value.split(',')
                      : e.target.value
                  )
                }
                input={<OutlinedInput label="Assigned Areas" />}
                renderValue={(selected) =>
                  areas
                    .filter((a: any) => selected.includes(a.id))
                    .map((a: any) => a.name)
                    .join(', ')
                }
              >
                {areas.map((area: any) => (
                  <MenuItem key={area.id} value={area.id}>
                    <Checkbox checked={assignedAreaIds.includes(area.id)} />
                    <ListItemText primary={area.name} />
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <TextField
              select
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              fullWidth
            >
              <MenuItem value="ACTIVE">Active</MenuItem>
              <MenuItem value="INACTIVE">Inactive</MenuItem>
            </TextField>
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating || updating}>
              Save Worker
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Worker Collection & Handover History Drawer */}
      <Drawer
        anchor="right"
        open={Boolean(historyWorkerId)}
        onClose={() => setHistoryWorkerId(null)}
        slotProps={{ paper: { sx: { width: { xs: '100%', sm: 540 }, p: 3 } } }}
      >
        {historyData && (
          <Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 700 }}>
                  {historyData.worker.name}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {formatDisplayPhone(historyData.worker.phone)}
                </Typography>
              </Box>
              <Button onClick={() => setHistoryWorkerId(null)}>Close</Button>
            </Box>

            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 1.5,
                p: 2,
                borderRadius: 2,
                border: '1px solid #E2E8F0',
                backgroundColor: '#F8FAFC',
                mb: 3,
              }}
            >
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Total Collected
                </Typography>
                <Typography variant="subtitle2" className="tabular-nums" sx={{ fontWeight: 700 }}>
                  {formatPkr(historyData.custody.verifiedCashCollectedPaisa)}
                </Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Handed Over
                </Typography>
                <Typography variant="subtitle2" className="tabular-nums" color="success.main" sx={{ fontWeight: 700 }}>
                  {formatPkr(historyData.custody.confirmedHandoversPaisa)}
                </Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">
                  Currently Held
                </Typography>
                <Typography variant="subtitle2" className="tabular-nums" color="warning.main" sx={{ fontWeight: 700 }}>
                  {formatPkr(historyData.custody.cashHeldPaisa)}
                </Typography>
              </Box>
            </Box>

            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
              Cash Collections
            </Typography>
            <TableContainer sx={{ mb: 3, border: '1px solid #E2E8F0', borderRadius: 1 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Customer</TableCell>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell>Date</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {historyData.collections.map((c: any) => (
                    <TableRow key={c.id}>
                      <TableCell>{c.customerName}</TableCell>
                      <TableCell align="right" className="tabular-nums">{formatPkr(c.amountPaisa)}</TableCell>
                      <TableCell>{formatKarachiDateTime(c.createdAt)}</TableCell>
                      <TableCell><StatusBadge status={c.verificationStatus} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>

            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
              Cash Handovers
            </Typography>
            <TableContainer sx={{ border: '1px solid #E2E8F0', borderRadius: 1 }}>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell align="right">Amount</TableCell>
                    <TableCell>Submitted</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {historyData.handovers.map((h: any) => (
                    <TableRow key={h.id}>
                      <TableCell align="right" className="tabular-nums">{formatPkr(h.amountPaisa)}</TableCell>
                      <TableCell>{formatKarachiDateTime(h.submittedAt)}</TableCell>
                      <TableCell><StatusBadge status={h.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
        )}
      </Drawer>
    </ProviderShell>
  );
};
