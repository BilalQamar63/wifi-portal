import React from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Grid,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import ArrowBackOutlinedIcon from '@mui/icons-material/ArrowBackOutlined';
import { useNavigate, useParams } from 'react-router-dom';
import { useGetProviderSummaryQuery } from '../../store/api/billingApi';
import { SuperAdminShell } from './SuperAdminShell';
import { KpiCard } from '../../components/common/KpiCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDate, formatPeriodLabel } from '../../lib/utils/timezone';

export const SuperAdminProviderSummaryPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { data, isLoading } = useGetProviderSummaryQuery({ id: id! });

  return (
    <SuperAdminShell
      title={data?.provider?.name || 'Provider Statistics'}
      breadcrumbs={['Super Admin', 'Providers', data?.provider?.name || 'Summary']}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2.5 }}>
        <Button startIcon={<ArrowBackOutlinedIcon />} onClick={() => navigate('/superadmin/providers')}>
          Back to Providers
        </Button>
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
                  {formatDisplayPhone(data.provider.phone)} · Customer payment and worker collection details are private
                </Typography>
              </Box>
              <StatusBadge status={data.provider.status} />
            </CardContent>
          </Card>

          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1.5 }}>
            Current Month: {formatPeriodLabel(data.billingPeriod)}
          </Typography>
          <Grid container spacing={2} sx={{ mb: 3 }}>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard title="Registered Customers" value={data.aggregates.totalCustomers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard title="Registered Workers" value={data.aggregates.totalWorkers} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard
                title="Negotiated Monthly Fee"
                value={
                  data.provider.monthlySoftwareFeePaisa == null
                    ? 'Not set'
                    : formatPkr(data.provider.monthlySoftwareFeePaisa)
                }
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard
                title="Billed This Month"
                value={formatPkr(data.aggregates.settlementBilledPaisa)}
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard
                title="Paid This Month"
                value={formatPkr(data.aggregates.settlementPaidPaisa)}
                tone="success"
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <KpiCard
                title="Remaining Due This Month"
                value={formatPkr(data.aggregates.settlementOutstandingPaisa)}
                subtitle={`${data.aggregates.pendingSettlementCount} submission(s) awaiting review`}
                tone={data.aggregates.settlementOutstandingPaisa > 0 ? 'warning' : 'success'}
              />
            </Grid>
          </Grid>

          <Card>
            <CardContent sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Current Month Subscription Invoice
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
                          No subscription invoice issued for this month.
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
        </>
      )}
    </SuperAdminShell>
  );
};
