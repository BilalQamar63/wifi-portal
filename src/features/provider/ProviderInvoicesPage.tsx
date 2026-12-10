import React, { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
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
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import { useNavigate } from '../../lib/navigation';
import {
  useGenerateInvoicesMutation,
  useGetProviderInvoicesQuery,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import {
  formatBillingDateRange,
  formatKarachiDate,
  formatPeriodLabel,
  getCurrentBillingPeriod,
  listRecentPeriods,
} from '../../lib/utils/timezone';

export const ProviderInvoicesPage: React.FC = () => {
  const navigate = useNavigate();
  const [billingPeriod, setBillingPeriod] = useState(getCurrentBillingPeriod());
  const [status, setStatus] = useState('ALL');
  const [genMessage, setGenMessage] = useState('');

  const periods = listRecentPeriods(6);
  const { data } = useGetProviderInvoicesQuery({ billingPeriod, status });
  const [generateInvoices, { isLoading: generating }] = useGenerateInvoicesMutation();

  const handleGenerate = async () => {
    setGenMessage('');
    const targetPeriod = billingPeriod === 'ALL' ? getCurrentBillingPeriod() : billingPeriod;
    const res = await generateInvoices({ billingPeriod: targetPeriod }).unwrap();
    setGenMessage(
      `Generated ${res.createdCount} new invoice(s) for ${formatPeriodLabel(res.billingPeriod)}.`
    );
  };

  return (
    <ProviderShell title="Monthly Bills" breadcrumbs={['Provider', 'Monthly Bills']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
          <TextField
            select
            size="small"
            label="Billing Month"
            value={billingPeriod}
            onChange={(e) => setBillingPeriod(e.target.value)}
            sx={{ minWidth: 185 }}
          >
            <MenuItem value="ALL">All Months</MenuItem>
            {periods.map((p) => (
              <MenuItem key={p} value={p}>
                {formatPeriodLabel(p)}
              </MenuItem>
            ))}
          </TextField>
          <TextField
            select
            size="small"
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            sx={{ minWidth: 150 }}
          >
            <MenuItem value="ALL">All Statuses</MenuItem>
            <MenuItem value="PAID">Paid</MenuItem>
            <MenuItem value="PARTIAL">Partial</MenuItem>
            <MenuItem value="PENDING">Pending</MenuItem>
            <MenuItem value="OVERDUE">Overdue</MenuItem>
            <MenuItem value="CANCELLED">Cancelled</MenuItem>
          </TextField>
        </Box>

        <Button
          variant="contained"
          startIcon={<ReceiptOutlinedIcon />}
          onClick={handleGenerate}
          disabled={generating}
        >
          {generating ? 'Generating...' : 'Generate Monthly Bills'}
        </Button>
      </Box>

      {genMessage && (
        <Alert severity="success" sx={{ mb: 2.5 }} onClose={() => setGenMessage('')}>
          {genMessage}
        </Alert>
      )}

      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Customer</TableCell>
                  <TableCell>Invoice & Period</TableCell>
                  <TableCell>Package</TableCell>
                  <TableCell align="right">Amount Due</TableCell>
                  <TableCell align="right">Paid</TableCell>
                  <TableCell align="right">Remaining</TableCell>
                  <TableCell>Due Date</TableCell>
                  <TableCell>Status</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.invoices || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} align="center" sx={{ py: 4 }}>
                      No invoices found for the selected filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data?.invoices || []).map((inv: any) => (
                    <TableRow key={inv.id} hover>
                      <TableCell>
                        <Button
                          size="small"
                          sx={{ p: 0, minWidth: 0, fontWeight: 600 }}
                          onClick={() => navigate(`/provider/customers/${inv.customerId}`)}
                        >
                          {inv.customerName}
                        </Button>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {formatDisplayPhone(inv.customerPhone)}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {formatPeriodLabel(inv.billingPeriod)}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                          {inv.invoiceNumber ? `${inv.invoiceNumber} · ` : ''}
                          {inv.periodStartDate && inv.periodEndDate
                            ? formatBillingDateRange(inv.periodStartDate, inv.periodEndDate)
                            : ''}
                        </Typography>
                      </TableCell>
                      <TableCell>{inv.packageSpeedSnapshot}</TableCell>
                      <TableCell align="right" className="tabular-nums">{formatPkr(inv.amountDuePaisa)}</TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ color: '#15803D' }}>
                        {formatPkr(inv.paidPaisa)}
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                        {formatPkr(inv.remainingPaisa)}
                      </TableCell>
                      <TableCell>{formatKarachiDate(inv.dueDate)}</TableCell>
                      <TableCell><StatusBadge status={inv.status} /></TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>
    </ProviderShell>
  );
};
