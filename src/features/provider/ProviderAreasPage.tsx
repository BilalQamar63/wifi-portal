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
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import AddOutlinedIcon from '@mui/icons-material/AddOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import {
  useCreateAreaMutation,
  useGetProviderAreasQuery,
  useUpdateAreaMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { EmptyState } from '../../components/common/EmptyState';
import { formatPkr } from '../../lib/utils/money';

export const ProviderAreasPage: React.FC = () => {
  const { data, isLoading } = useGetProviderAreasQuery();
  const [createArea, { isLoading: creating }] = useCreateAreaMutation();
  const [updateArea, { isLoading: updating }] = useUpdateAreaMutation();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingArea, setEditingArea] = useState<any>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [errMsg, setErrMsg] = useState('');

  const openCreate = () => {
    setEditingArea(null);
    setName('');
    setDescription('');
    setStatus('ACTIVE');
    setErrMsg('');
    setDialogOpen(true);
  };

  const openEdit = (area: any) => {
    setEditingArea(area);
    setName(area.name);
    setDescription(area.description || '');
    setStatus(area.status);
    setErrMsg('');
    setDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    try {
      if (editingArea) {
        await updateArea({
          id: editingArea.id,
          body: { name, description, status },
        }).unwrap();
      } else {
        await createArea({ name, description, status }).unwrap();
      }
      setDialogOpen(false);
    } catch (err: any) {
      setErrMsg(err?.data?.error || 'Failed to save area');
    }
  };

  return (
    <ProviderShell title="Operating Areas" breadcrumbs={['Provider', 'Areas']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Organize service zones, assign collection workers, and track area-level monthly recovery.
        </Typography>
        <Button variant="contained" startIcon={<AddOutlinedIcon />} onClick={openCreate}>
          Add Area
        </Button>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          {!isLoading && (!data?.areas || data.areas.length === 0) ? (
            <Box sx={{ p: 3 }}>
              <EmptyState
                title="No operating areas yet"
                description="Create your first service zone before adding workers and customers."
                actionLabel="Add Area"
                onAction={openCreate}
              />
            </Box>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Area Name</TableCell>
                    <TableCell>Assigned Workers</TableCell>
                    <TableCell align="right">Customers</TableCell>
                    <TableCell align="right">Monthly Collection</TableCell>
                    <TableCell align="right">Pending Bills</TableCell>
                    <TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(data?.areas || []).map((a: any) => (
                    <TableRow key={a.id} hover>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {a.name}
                        </Typography>
                        {a.description && (
                          <Typography variant="caption" color="text.secondary">
                            {a.description}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell>
                        {a.assignedWorkers.length > 0
                          ? a.assignedWorkers.map((w: any) => w.name).join(', ')
                          : 'Unassigned'}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">{a.totalCustomers}</TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D', fontWeight: 600 }}>
                        {formatPkr(a.monthlyCollectionPaisa)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums">{a.pendingBills}</TableCell>
                      <TableCell>
                        <StatusBadge status={a.status} />
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          startIcon={<EditOutlinedIcon fontSize="small" />}
                          onClick={() => openEdit(a)}
                        >
                          Edit
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleSubmit}>
          <DialogTitle>{editingArea ? 'Edit Operating Area' : 'Create Operating Area'}</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {errMsg && <Alert severity="error">{errMsg}</Alert>}
            <TextField
              label="Area Name"
              placeholder="e.g., Gulshan-e-Iqbal Block 13"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="Description (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              fullWidth
            />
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
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="contained" disabled={creating || updating}>
              Save Area
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </ProviderShell>
  );
};
