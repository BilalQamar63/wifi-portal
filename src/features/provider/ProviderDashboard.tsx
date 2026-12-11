import React, { useState } from 'react';
import {
  Box,
  Button,
  Grid,
  MenuItem,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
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

        </>
      )}
    </ProviderShell>
  );
};
