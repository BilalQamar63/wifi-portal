import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';
import { formatKarachiDateTime } from '../../lib/utils/timezone';

export interface AuthorizedUrlPayload {
  url: string;
  deliveryType: 'authenticated' | 'upload';
  expiresAt: string | null;
  format: string;
  mimeType: string;
  bytes: number;
  uploadedAt: string | Date;
}

interface AuthorizedReceiptImageProps {
  loadUrl: () => Promise<AuthorizedUrlPayload>;
  alt: string;
  maxHeight?: number;
}

export const AuthorizedReceiptImage: React.FC<AuthorizedReceiptImageProps> = ({
  loadUrl,
  alt,
  maxHeight = 420,
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<AuthorizedUrlPayload | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setPayload(null);

    loadUrl()
      .then((res) => {
        if (!active) return;
        setPayload(res);
      })
      .catch((err: any) => {
        if (!active) return;
        setError(err?.data?.error || err?.message || 'Unable to load authorized receipt image.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadUrl]);

  if (loading) {
    return (
      <Box sx={{ py: 5, display: 'grid', placeItems: 'center' }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  if (error || !payload?.url) {
    return <Alert severity="error">{error || 'Receipt image is unavailable.'}</Alert>;
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <Box
        component="img"
        src={payload.url}
        alt={alt}
        sx={{
          width: '100%',
          maxHeight,
          objectFit: 'contain',
          borderRadius: 1.5,
          border: '1px solid #E2E8F0',
          backgroundColor: '#F8FAFC',
        }}
      />
      <Typography variant="caption" color="text.secondary">
        {payload.format.toUpperCase()} · {(payload.bytes / 1024).toFixed(0)} KB · Uploaded{' '}
        {formatKarachiDateTime(payload.uploadedAt)}
        {payload.expiresAt ? ' · Short-lived authenticated link' : ''}
      </Typography>
    </Box>
  );
};

interface AuthorizedReceiptDialogProps {
  open: boolean;
  title?: string;
  onClose: () => void;
  loadUrl: (() => Promise<AuthorizedUrlPayload>) | null;
}

export const AuthorizedReceiptDialog: React.FC<AuthorizedReceiptDialogProps> = ({
  open,
  title = 'Payment Receipt Screenshot',
  onClose,
  loadUrl,
}) => (
  <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
    <DialogTitle>{title}</DialogTitle>
    <DialogContent>
      {open && loadUrl && <AuthorizedReceiptImage loadUrl={loadUrl} alt={title} />}
    </DialogContent>
    <DialogActions>
      <Button onClick={onClose}>Close</Button>
    </DialogActions>
  </Dialog>
);
