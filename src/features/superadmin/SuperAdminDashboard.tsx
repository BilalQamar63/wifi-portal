import React, { useState } from 'react';
import {
  Box,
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
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useGetSuperAdminDashboardQuery } from '../../store/api/billingApi';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { formatPkr } from '../../lib/utils/money';
import {
  formatKarachiDateTime,
  formatPeriodLabel,
  getCurrentBillingPeriod,
  listRecentPeriods,
} from '../../lib/utils/timezone';
import { SuperAdminShell } from './SuperAdminShell';

export const SuperAdminDashboard: React.FC = () => {
  const [period, setPeriod] = useState(getCurrentBillingPeriod());
  const periods = listRecentPeriods(6);
  const { data, isLoading } = useGetSuperAdminDashboardQuery(period);

  return (
    <SuperAdminShell title="Platform Overview" breadcrumbs={['Super Admin', 'Dashboard']}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 2 }}>
        <Typography variant="body2" color="text.secondary">
          Platform subscriptions, SaaS settlements, and tenant overview (provider earnings, customer dues, and operating areas are strictly private).
        </Typography>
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
        <Grid container spacing={2}>
          {Array.from({ length: 8 }).map((_, i) => (
            <Grid key={i} size={{ xs: 12, sm: 6, md: 3 }}>
              <Skeleton variant="rounded" height={106} />
            </Grid>
          ))}
        </Grid>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard title="Total Providers" value={data.kpis.totalProviders} tone="info" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard title="Active Providers" value={data.kpis.activeProviders} tone="success" />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard title="Registered Customers" value={data.kpis.totalCustomers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard title="Registered Workers" value={data.kpis.totalWorkers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Settlement Billed (Month)"
                value={formatPkr(data.kpis.settlementBilledMonthPaisa)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Settlement Collected (Month)"
                value={formatPkr(data.kpis.settlementCollectedMonthPaisa)}
                tone="success"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Settlements Pending"
                value={formatPkr(data.kpis.totalSettlementOutstandingPaisa)}
                subtitle={`${data.kpis.pendingSettlementSubmissionsCount} submission(s) awaiting review`}
                tone="warning"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Verified Settlements"
                value={data.kpis.verifiedSettlementPaymentsCount}
                tone="info"
              />
            </Grid>
          </Grid>

          <Grid container spacing={2.5} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, lg: 6 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Platform Settlement Billed vs Collected (PKR)
                  </Typography>
                  <Box sx={{ width: '100%', height: 280 }}>
                    <ResponsiveContainer>
                      <BarChart data={data.monthlyTrends}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="settlementBilledPkr" name="Billed (PKR)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="settlementCollectedPkr" name="Collected (PKR)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, lg: 6 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Provider Settlement Paid vs Balance Due (PKR)
                  </Typography>
                  <Box sx={{ width: '100%', height: 280 }}>
                    <ResponsiveContainer>
                      <BarChart
                        data={data.providerSummaries.map((p: any) => ({
                          name: p.name,
                          paidPkr: Math.round(p.settlementPaidPaisa / 100),
                          duePkr: Math.round(p.settlementOutstandingPaisa / 100),
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="paidPkr" name="Paid (PKR)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="duePkr" name="Balance Due (PKR)" fill="#B45309" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, lg: 7 }}>
              <Card>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Recent Provider Settlement Activity
                  </Typography>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Provider</TableCell>
                          <TableCell align="right">Amount</TableCell>
                          <TableCell>Method</TableCell>
                          <TableCell>Status</TableCell>
                          <TableCell>Date</TableCell>
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {data.recentSettlementActivity.length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={5} align="center">
                              No settlement submissions yet.
                            </TableCell>
                          </TableRow>
                        ) : (
                          data.recentSettlementActivity.map((item: any) => (
                            <TableRow key={item.id}>
                              <TableCell>{item.providerName}</TableCell>
                              <TableCell align="right" className="tabular-nums">
                                {formatPkr(item.amountPaisa)}
                              </TableCell>
                              <TableCell>{item.paymentMethod}</TableCell>
                              <TableCell>
                                <StatusBadge status={item.verificationStatus} />
                              </TableCell>
                              <TableCell>{formatKarachiDateTime(item.createdAt)}</TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </TableContainer>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, lg: 5 }}>
              <Card>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Recent Platform Events
                  </Typography>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    {data.recentNotifications.length === 0 ? (
                      <Typography variant="body2" color="text.secondary">
                        No recent events recorded.
                      </Typography>
                    ) : (
                      data.recentNotifications.map((n: any) => (
                        <Box
                          key={n.id}
                          sx={{ pb: 1.5, borderBottom: '1px solid #F1F5F9', '&:last-child': { borderBottom: 0, pb: 0 } }}
                        >
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {n.title}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {n.message}
                          </Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                            {formatKarachiDateTime(n.createdAt)}
                          </Typography>
                        </Box>
                      ))
                    )}
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>
        </>
      )}
    </SuperAdminShell>
  );
};
