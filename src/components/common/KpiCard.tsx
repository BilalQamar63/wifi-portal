import React from 'react';
import { Card, CardContent, Typography, Box } from '@mui/material';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  tone?: 'default' | 'success' | 'warning' | 'error' | 'info';
}

const TONE_VALUE_COLORS: Record<NonNullable<KpiCardProps['tone']>, string> = {
  default: '#0F172A',
  success: '#15803D',
  warning: '#B45309',
  error: '#B91C1C',
  info: '#0F766E',
};

export const KpiCard: React.FC<KpiCardProps> = ({
  title,
  value,
  subtitle,
  tone = 'default',
}) => {
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent
        sx={{
          p: 2.25,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          '&:last-child': { pb: 2.25 },
        }}
      >
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ fontWeight: 500, mb: 0.75, fontSize: '0.8125rem' }}
        >
          {title}
        </Typography>
        <Box
          sx={{
            fontFamily: '"JetBrains Mono", monospace',
            fontVariantNumeric: 'tabular-nums',
            fontSize: '1.375rem',
            fontWeight: 600,
            color: TONE_VALUE_COLORS[tone],
            lineHeight: 1.25,
          }}
        >
          {value}
        </Box>
        {subtitle && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ display: 'block', mt: 0.75, fontSize: '0.75rem' }}
          >
            {subtitle}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
};
