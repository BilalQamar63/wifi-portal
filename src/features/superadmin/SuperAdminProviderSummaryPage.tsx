import React, { useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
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
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useParams } from 'next/navigation';
import { useNavigate } from '../../lib/navigation';
import { useGetProviderSummaryQuery } from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDate, formatPeriodLabel, getCurrentBillingPeriod, listRecentPeriods } from '../../lib/utils/timezone';

export const SuperAdminProviderSummaryPage: React.FC = () => {
  const id = useParams<{ id: string }>()?.id;
  const navigate = useNavigate();
  const [period, setPeriod] = useState(getCurrentBillingPeriod());
  const periods = listRecentPeriods(6);
  const { data, isLoading } = useGetProviderSummaryQuery(
    { id: id ?? '', billingPeriod: period },
    { skip: !id }
  );

  return (
    <SuperAdminShell
      title={data?.provider?.name || 'Provider Statistics'}
      breadcrumbs={['Super Admin', 'Providers', data?.provider?.name || 'Summary']}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5, flexWrap: 'wrap', gap: 2 }}>
        <Button startIcon={<ArrowBackOutlinedIcon />} onClick={() => navigate('/superadmin/providers')}>
          Back to Providers
        </Button>
        <TextField
          select
          size="small"
          label="Billing Month"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          sx={{ minWidth: 190 }}
        >
          {periods.map((p) => (
            <MenuItem key={p} value={p}>
              {formatPeriodLabel(p)}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      {isLoading || !data ? (
        <Skeleton variant="rounded" height={280} />
      ) : (
        <>
          <Card sx={{ mb: 3 }}>
            <CardContent sx={{ p: 2.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 700 }}>
                  {data.provider.name}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {formatDisplayPhone(data.provider.phone)} · Tenant privacy enforced (provider earnings, customer dues, and operating areas are hidden)
                </Typography>
              </Box>
              <StatusBadge status={data.provider.status} />
            </CardContent>
          </Card>

          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 2 }}>
              <KpiCard title="Registered Customers" value={data.aggregates.totalCustomers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2 }}>
              <KpiCard title="Registered Workers" value={data.aggregates.totalWorkers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.5 }}>
              <KpiCard
                title="Settlement Billed"
                value={formatPkr(data.aggregates.settlementBilledPaisa)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2.5 }}>
              <KpiCard
                title="Settlement Paid"
                value={formatPkr(data.aggregates.settlementPaidPaisa)}
                tone="success"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Settlement Balance Due"
                value={formatPkr(data.aggregates.settlementOutstandingPaisa)}
                subtitle={`${data.aggregates.pendingSettlementCount} submission(s) awaiting review`}
                tone={data.aggregates.settlementOutstandingPaisa > 0 ? 'warning' : 'success'}
              />
            </Grid>
          </Grid>

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Card>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    6-Month Platform Settlement History (PKR)
                  </Typography>
                  <Box sx={{ width: '100%', height: 260 }}>
                    <ResponsiveContainer>
                      <BarChart data={data.monthlyTrends}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="settlementBilledPkr" name="Billed (PKR)" fill="#94A3B8" />
                        <Bar dataKey="settlementCollectedPkr" name="Collected (PKR)" fill="#0F766E" />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, lg: 6 }}>
              <Card>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Provider Settlement Invoices
                  </Typography>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Month</TableCell>
                          <TableCell>Description</TableCell>
                          <TableCell align="right">Net Due</TableCell>
                          <TableCell>Due Date</TableCell>
                          <TableCell>Status</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {data.settlementInvoices.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={5} align="center">
                              No settlement invoices issued yet.
                            </TableCell>
                          </TableRow>
                        ) : (
                          data.settlementInvoices.map((inv: any) => (
                            <TableRow key={inv.id}>
                              <TableCell>{inv.billingPeriod}</TableCell>
                              <TableCell>{inv.description}</TableCell>
                              <TableCell align="right" className="tabular-nums">
                                {formatPkr(inv.amountDuePaisa + (inv.adjustmentPaisa || 0))}
                              </TableCell>
                              <TableCell>{formatKarachiDate(inv.dueDate)}</TableCell>
                              <TableCell>
                                <StatusBadge status={inv.status} />
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </CardContent>
              </Card>
            </Grid>
          </Grid>
        </>
      )}
    </SuperAdminShell>
  );
};
