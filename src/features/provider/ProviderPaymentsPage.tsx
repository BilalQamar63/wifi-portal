import React, { useCallback, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  Drawer,
  IconButton,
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
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import AttachFileOutlinedIcon from '@mui/icons-material/AttachFileOutlined';
import { useSearchParams } from 'react-router-dom';
import {
  useAddPaymentAttachmentMutation,
  useAuthorizePaymentAttachmentUploadMutation,
  useGetProviderPaymentsQuery,
  useGetProviderWorkersQuery,
  useLazyGetPaymentAttachmentUrlQuery,
  useLazyGetProviderReceiptUrlQuery,
  useRejectCustomerPaymentMutation,
  useRemovePaymentAttachmentMutation,
  useRemoveProviderPaymentReceiptMutation,
  useVerifyCustomerPaymentMutation,
} from '../../store/api/billingApi';
import { ProviderShell } from './ProviderShell';
import { StatusBadge } from '../../components/common/StatusBadge';
import {
  AuthorizedReceiptDialog,
  AuthorizedReceiptImage,
} from '../../components/common/AuthorizedReceiptViewerDialog';
import { CloudinaryImageUpload } from '../../components/common/CloudinaryImageUpload';
import { formatPkr } from '../../lib/utils/money';
import { formatDisplayPhone } from '../../lib/utils/phone';
import { formatKarachiDateTime } from '../../lib/utils/timezone';

export const ProviderPaymentsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [status, setStatus] = useState(searchParams.get('status') || 'ALL');
  const [method, setMethod] = useState('ALL');
  const [workerId, setWorkerId] = useState('ALL');

  const { data } = useGetProviderPaymentsQuery({ status, method, workerId });
  const { data: workersData } = useGetProviderWorkersQuery();

  const [verifyPayment, { isLoading: verifying }] = useVerifyCustomerPaymentMutation();
  const [rejectPayment, { isLoading: rejecting }] = useRejectCustomerPaymentMutation();
  const [triggerReceiptUrl] = useLazyGetProviderReceiptUrlQuery();
  const [removeReceipt, { isLoading: removingReceipt }] = useRemoveProviderPaymentReceiptMutation();
  const [authorizeAttachmentUpload] = useAuthorizePaymentAttachmentUploadMutation();
  const [addAttachment] = useAddPaymentAttachmentMutation();
  const [triggerAttachmentUrl] = useLazyGetPaymentAttachmentUrlQuery();
  const [removeAttachment] = useRemovePaymentAttachmentMutation();

  const [selected, setSelected] = useState<any>(null);
  const [verifyNotes, setVerifyNotes] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [drawerErr, setDrawerErr] = useState('');
  const [viewAttachmentPublicId, setViewAttachmentPublicId] = useState<string | null>(null);

  const selectedId = selected?.id || null;
  const loadSelectedReceipt = useCallback(() => {
    if (!selectedId) return Promise.reject(new Error('No payment selected'));
    return triggerReceiptUrl(selectedId).unwrap();
  }, [selectedId, triggerReceiptUrl]);

  const loadSelectedAttachment = useCallback(() => {
    if (!selectedId || !viewAttachmentPublicId) {
      return Promise.reject(new Error('No attachment selected'));
    }
    return triggerAttachmentUrl({
      paymentId: selectedId,
      publicId: viewAttachmentPublicId,
    }).unwrap();
  }, [selectedId, viewAttachmentPublicId, triggerAttachmentUrl]);

  const handleApprove = async () => {
    if (!selected) return;
    setDrawerErr('');
    try {
      await verifyPayment({ id: selected.id, notes: verifyNotes }).unwrap();
      setSelected(null);
      setVerifyNotes('');
    } catch (err: any) {
      setDrawerErr(err?.data?.error || 'Failed to approve payment');
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    setDrawerErr('');
    if (rejectReason.trim().length < 3) {
      setDrawerErr('Please provide a clear rejection reason');
      return;
    }
    try {
      await rejectPayment({ id: selected.id, reason: rejectReason.trim() }).unwrap();
      setSelected(null);
      setRejectReason('');
    } catch (err: any) {
      setDrawerErr(err?.data?.error || 'Failed to reject payment');
    }
  };

  const handleRemoveUnverifiedReceipt = async () => {
    if (!selected) return;
    setDrawerErr('');
    try {
      await removeReceipt(selected.id).unwrap();
      setSelected({ ...selected, hasReceipt: false, receiptMetadata: null });
    } catch (err: any) {
      setDrawerErr(err?.data?.error || 'Failed to remove receipt');
    }
  };

  return (
    <ProviderShell title="Payments & Verification" breadcrumbs={['Provider', 'Payments']}>
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2.5, flexWrap: 'wrap' }}>
        <TextField
          select
          size="small"
          label="Verification Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          sx={{ minWidth: 195 }}
        >
          <MenuItem value="ALL">All Payments</MenuItem>
          <MenuItem value="PENDING_VERIFICATION">Awaiting Verification</MenuItem>
          <MenuItem value="VERIFIED">Verified</MenuItem>
          <MenuItem value="REJECTED">Rejected</MenuItem>
          <MenuItem value="REVERSED">Reversed</MenuItem>
        </TextField>

        <TextField
          select
          size="small"
          label="Method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          sx={{ minWidth: 155 }}
        >
          <MenuItem value="ALL">All Methods</MenuItem>
          <MenuItem value="CASH">Cash</MenuItem>
          <MenuItem value="JAZZCASH">JazzCash</MenuItem>
          <MenuItem value="EASYPAISA">Easypaisa</MenuItem>
          <MenuItem value="BANK_TRANSFER">Bank Transfer</MenuItem>
          <MenuItem value="RAAST">Raast</MenuItem>
        </TextField>

        <TextField
          select
          size="small"
          label="Collected By"
          value={workerId}
          onChange={(e) => setWorkerId(e.target.value)}
          sx={{ minWidth: 165 }}
        >
          <MenuItem value="ALL">All Sources</MenuItem>
          {(workersData?.workers || []).map((w: any) => (
            <MenuItem key={w.id} value={w.id}>
              {w.name}
            </MenuItem>
          ))}
        </TextField>
      </Box>

      <Card>
        <CardContent sx={{ p: 0 }}>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Date</TableCell>
                  <TableCell>Customer</TableCell>
                  <TableCell align="right">Amount</TableCell>
                  <TableCell>Method</TableCell>
                  <TableCell>Month</TableCell>
                  <TableCell>Reference</TableCell>
                  <TableCell>Worker</TableCell>
                  <TableCell>Status</TableCell>
                  <TableCell align="right">Action</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(data?.payments || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                      No payment records match your filter.
                    </TableCell>
                  </TableRow>
                ) : (
                  (data?.payments || []).map((p: any) => (
                    <TableRow key={p.id} hover>
                      <TableCell>{formatKarachiDateTime(p.createdAt)}</TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {p.customerName}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatDisplayPhone(p.customerPhone)}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" className="tabular-nums" sx={{ fontWeight: 700 }}>
                        {formatPkr(p.amountPaisa)}
                      </TableCell>
                      <TableCell>{p.paymentMethod}</TableCell>
                      <TableCell>{p.targetBillingPeriod || 'Auto'}</TableCell>
                      <TableCell>{p.transactionReference || '—'}</TableCell>
                      <TableCell>{p.collectedByWorkerName || 'Portal'}</TableCell>
                      <TableCell>
                        <StatusBadge status={p.verificationStatus} />
                      </TableCell>
                      <TableCell align="right">
                        <Button
                          size="small"
                          variant={p.verificationStatus === 'PENDING_VERIFICATION' ? 'contained' : 'outlined'}
                          startIcon={<ReceiptLongOutlinedIcon fontSize="small" />}
                          onClick={() => {
                            setSelected(p);
                            setDrawerErr('');
                            setVerifyNotes('');
                            setRejectReason('');
                          }}
                        >
                          {p.verificationStatus === 'PENDING_VERIFICATION' ? 'Review' : 'Details'}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </CardContent>
      </Card>

      {/* Payment Verification Drawer */}
      <Drawer
        anchor="right"
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 }, p: 3 } } }}
      >
        {selected && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                Payment Verification
              </Typography>
              <Button onClick={() => setSelected(null)}>Close</Button>
            </Box>

            <StatusBadge status={selected.verificationStatus} />

            {drawerErr && <Alert severity="error">{drawerErr}</Alert>}

            <Box
              sx={{
                p: 2,
                border: '1px solid #E2E8F0',
                borderRadius: 2,
                backgroundColor: '#F8FAFC',
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 1.5,
              }}
            >
              <Box>
                <Typography variant="caption" color="text.secondary">Customer</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{selected.customerName}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Phone</Typography>
                <Typography variant="body2">{formatDisplayPhone(selected.customerPhone)}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Submitted Amount</Typography>
                <Typography variant="subtitle1" className="tabular-nums" sx={{ fontWeight: 700 }}>
                  {formatPkr(selected.amountPaisa)}
                </Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Target Month</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{selected.targetBillingPeriod || 'Oldest Due'}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Method</Typography>
                <Typography variant="body2">{selected.paymentMethod}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Transaction Ref</Typography>
                <Typography variant="body2">{selected.transactionReference || '—'}</Typography>
              </Box>
            </Box>

            {selected.hasReceipt && (
              <Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Payment Screenshot
                  </Typography>
                  {selected.verificationStatus === 'PENDING_VERIFICATION' && (
                    <Button
                      size="small"
                      color="error"
                      startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                      disabled={removingReceipt}
                      onClick={handleRemoveUnverifiedReceipt}
                    >
                      Remove Image
                    </Button>
                  )}
                </Box>
                <AuthorizedReceiptImage
                  loadUrl={loadSelectedReceipt}
                  alt="Customer payment screenshot"
                  maxHeight={280}
                />
              </Box>
            )}

            {selected.verificationStatus === 'PENDING_VERIFICATION' && (
              <>
                <Divider />
                <TextField
                  label="Internal Verification Note (optional)"
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  fullWidth
                  size="small"
                />
                <Button
                  variant="contained"
                  color="success"
                  disabled={verifying || rejecting}
                  onClick={handleApprove}
                >
                  {verifying ? 'Approving...' : 'Approve & Allocate Payment'}
                </Button>

                <Divider />
                <TextField
                  label="Rejection Reason (required to reject)"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  fullWidth
                  size="small"
                />
                <Button
                  variant="outlined"
                  color="error"
                  disabled={verifying || rejecting}
                  onClick={handleReject}
                >
                  {rejecting ? 'Rejecting...' : 'Reject Submission'}
                </Button>
              </>
            )}

            {selected.rejectionReason && (
              <Alert severity="error">
                Rejection reason: {selected.rejectionReason}
              </Alert>
            )}

            {/* Authorized Payment Attachments */}
            <Divider />
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                Payment Attachments ({(selected.attachments || []).length})
              </Typography>
              {(selected.attachments || []).map((att: any) => (
                <Box
                  key={att.publicId}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    py: 0.75,
                    borderBottom: '1px solid #F1F5F9',
                  }}
                >
                  <Button
                    size="small"
                    startIcon={<AttachFileOutlinedIcon fontSize="small" />}
                    onClick={() => setViewAttachmentPublicId(att.publicId)}
                  >
                    {att.format?.toUpperCase()} ({(att.bytes / 1024).toFixed(0)} KB)
                  </Button>
                  <IconButton
                    size="small"
                    color="error"
                    aria-label="Delete attachment"
                    onClick={async () => {
                      try {
                        await removeAttachment({
                          paymentId: selected.id,
                          publicId: att.publicId,
                        }).unwrap();
                        setSelected({
                          ...selected,
                          attachments: selected.attachments.filter(
                            (x: any) => x.publicId !== att.publicId
                          ),
                        });
                      } catch (err: any) {
                        setDrawerErr(err?.data?.error || 'Failed to remove attachment');
                      }
                    }}
                  >
                    <DeleteOutlineOutlinedIcon fontSize="small" />
                  </IconButton>
                </Box>
              ))}
              <Box sx={{ mt: 1.5 }}>
                <CloudinaryImageUpload
                  label="Add Supporting Attachment"
                  helperText="Optional bank slip or adjustment proof (JPG/PNG/WebP, max 5 MB)"
                  onRequestUploadAuth={(meta) =>
                    authorizeAttachmentUpload({ paymentId: selected.id, ...meta }).unwrap()
                  }
                  onUploaded={async (res) => {
                    try {
                      const added = await addAttachment({
                        paymentId: selected.id,
                        uploadTicketId: res.uploadTicketId,
                        publicId: res.publicId,
                      }).unwrap();
                      setSelected({
                        ...selected,
                        attachments: [...(selected.attachments || []), added.attachment],
                      });
                    } catch (err: any) {
                      setDrawerErr(err?.data?.error || 'Failed to save attachment');
                    }
                  }}
                />
              </Box>
            </Box>
          </Box>
        )}
      </Drawer>

      <AuthorizedReceiptDialog
        open={Boolean(viewAttachmentPublicId)}
        title="Payment Supporting Attachment"
        onClose={() => setViewAttachmentPublicId(null)}
        loadUrl={viewAttachmentPublicId ? loadSelectedAttachment : null}
      />
    </ProviderShell>
  );
};
