import React, { useState } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  MenuItem,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useNavigate } from '../../lib/navigation';
import { useGetProviderDashboardQuery } from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { KpiCard } from '../../components/common/KpiCard';
import { formatPkr } from '../../lib/utils/money';
import {
  formatPeriodLabel,
  getCurrentBillingPeriod,
  listRecentPeriods,
} from '../../lib/utils/timezone';

const PIE_COLORS = ['#15803D', '#D97706', '#DC2626', '#0F766E', '#1D4ED8'];

export const ProviderDashboard: React.FC = () => {
  const [period, setPeriod] = useState(getCurrentBillingPeriod());
  const periods = listRecentPeriods(6);
  const navigate = useNavigate();
  const { data, isLoading } = useGetProviderDashboardQuery(period);

  return (
    <ProviderShell title="Provider Dashboard" breadcrumbs={['Provider', 'Dashboard']}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 3,
          flexWrap: 'wrap',
          gap: 2,
        }}
      >
        <Typography variant="body2" color="text.secondary">
          Monthly billing performance, worker cash custody, and verification queue.
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField
            select
            size="small"
            label="Billing Month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            sx={{ minWidth: 185 }}
          >
            {periods.map((p) => (
              <MenuItem key={p} value={p}>
                {formatPeriodLabel(p)}
              </MenuItem>
            ))}
          </TextField>
          {data?.kpis?.pendingPaymentVerifications > 0 && (
            <Button
              variant="contained"
              onClick={() => navigate('/provider/payments?status=PENDING_VERIFICATION')}
            >
              Review {data.kpis.pendingPaymentVerifications} Pending Receipt(s)
            </Button>
          )}
        </Box>
      </Box>

      {isLoading || !data ? (
        <Grid container spacing={2}>
          {Array.from({ length: 8 }).map((_, i) => (
            <Grid key={i} size={{ xs: 12, sm: 6, md: 3 }}>
              <Skeleton variant="rounded" height={104} />
            </Grid>
          ))}
        </Grid>
      ) : (
        <>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Current-Month Collection"
                value={formatPkr(data.kpis.currentMonthCollectionPaisa)}
                subtitle={`Expected: ${formatPkr(data.kpis.currentMonthExpectedPaisa)}`}
                tone="success"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Total Outstanding Dues"
                value={formatPkr(data.kpis.totalOutstandingDuesPaisa)}
                tone="error"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Cash Held by Workers"
                value={formatPkr(data.kpis.cashHeldByWorkersPaisa)}
                tone="warning"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <KpiCard
                title="Pending Verifications"
                value={data.kpis.pendingPaymentVerifications}
                subtitle="Customer screenshots awaiting review"
                tone="info"
              />
            </Grid>

            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Customers" value={data.kpis.totalCustomers} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Workers" value={data.kpis.totalWorkers} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Areas" value={data.kpis.totalAreas} />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Paid" value={data.kpis.paidCustomers} tone="success" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Partial" value={data.kpis.partialCustomers} tone="warning" />
            </Grid>
            <Grid size={{ xs: 6, sm: 4, md: 2 }}>
              <KpiCard title="Pending / Overdue" value={data.kpis.pendingCustomers} tone="error" />
            </Grid>
          </Grid>

          <Grid container spacing={2.5} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, lg: 7 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Monthly Collection vs Expected Billing (PKR)
                  </Typography>
                  <Box sx={{ width: '100%', height: 270 }}>
                    <ResponsiveContainer>
                      <BarChart data={data.charts.monthlyCollections}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="period" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Legend />
                        <Bar dataKey="expectedPkr" name="Expected (PKR)" fill="#94A3B8" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="collectedPkr" name="Collected (PKR)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, lg: 5 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Paid vs Pending Customers ({formatPeriodLabel(period)})
                  </Typography>
                  <Box sx={{ width: '100%', height: 270 }}>
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={data.charts.paidVsPending}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="46%"
                          outerRadius={72}
                          label
                        >
                          {data.charts.paidVsPending.map((_: any, idx: number) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>

          <Grid container spacing={2.5}>
            <Grid size={{ xs: 12, md: 4 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Area-wise Customers
                  </Typography>
                  <Box sx={{ width: '100%', height: 230 }}>
                    <ResponsiveContainer>
                      <BarChart data={data.charts.areaDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="customers" name="Customers" fill="#0F172A" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, md: 4 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Worker-wise Collections (PKR)
                  </Typography>
                  <Box sx={{ width: '100%', height: 230 }}>
                    <ResponsiveContainer>
                      <BarChart data={data.charts.workerCollections}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip />
                        <Bar dataKey="collectedPkr" name="Collected (PKR)" fill="#0F766E" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>

            <Grid size={{ xs: 12, md: 4 }}>
              <Card sx={{ height: '100%' }}>
                <CardContent sx={{ p: 2.5 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                    Payment Method Breakdown
                  </Typography>
                  <Box sx={{ width: '100%', height: 230 }}>
                    <ResponsiveContainer>
                      <PieChart>
                        <Pie
                          data={data.charts.paymentMethods}
                          dataKey="totalPkr"
                          nameKey="method"
                          cx="50%"
                          cy="50%"
                          outerRadius={76}
                        >
                          {data.charts.paymentMethods.map((_: any, idx: number) => (
                            <Cell key={idx} fill={PIE_COLORS[(idx + 2) % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          </Grid>
        </>
      )}
    </ProviderShell>
  );
};
