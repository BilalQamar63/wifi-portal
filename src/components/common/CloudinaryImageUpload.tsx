import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  LinearProgress,
  Typography,
} from '@mui/material';
import CloudUploadOutlinedIcon from '@mui/icons-material/CloudUploadOutlined';
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import {
  type ClientSignedUploadAuth,
  uploadFileToCloudinarySigned,
  validateClientImageFile,
} from '../../lib/storage/clientUpload';

export interface UploadedCloudinarySelection {
  uploadTicketId: string;
  publicId: string;
  previewUrl: string;
  filename: string;
  bytes: number;
}

interface CloudinaryImageUploadProps {
  label?: string;
  helperText?: string;
  existingImageUrl?: string | null;
  disabled?: boolean;
  onRequestUploadAuth: (meta: {
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    bytes: number;
    filename: string;
  }) => Promise<ClientSignedUploadAuth>;
  onUploaded: (result: UploadedCloudinarySelection) => void;
  onRemove?: () => Promise<void> | void;
}

export const CloudinaryImageUpload: React.FC<CloudinaryImageUploadProps> = ({
  label = 'Upload Image',
  helperText = 'Drag & drop or browse (JPG, JPEG, PNG, WebP · max 5 MB)',
  existingImageUrl = null,
  disabled = false,
  onRequestUploadAuth,
  onUploaded,
  onRemove,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingImageUrl);
  const [fileInfo, setFileInfo] = useState<string>('');

  useEffect(() => {
    setPreviewUrl(existingImageUrl || null);
  }, [existingImageUrl]);

  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const handleSelectedFile = async (file: File | null) => {
    if (!file || disabled) return;
    setErrorMsg('');
    setSuccessMsg('');
    setProgress(0);

    try {
      const meta = await validateClientImageFile(file);
      const localUrl = URL.createObjectURL(file);
      setPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return localUrl;
      });
      setFileInfo(`${file.name} (${(file.size / 1024).toFixed(0)} KB)`);

      setUploading(true);
      const auth = await onRequestUploadAuth(meta);
      const uploaded = await uploadFileToCloudinarySigned({
        file,
        auth,
        onProgress: (pct) => setProgress(pct),
      });

      setProgress(100);
      setSuccessMsg('Image uploaded securely and ready to save.');
      onUploaded({
        uploadTicketId: uploaded.uploadTicketId,
        publicId: uploaded.publicId,
        previewUrl: localUrl,
        filename: file.name,
        bytes: file.size,
      });
    } catch (err: any) {
      const msg =
        err?.data?.error ||
        err?.message ||
        'Image upload failed. Please try again.';
      setErrorMsg(msg);
      setProgress(0);
      if (!existingImageUrl) {
        setPreviewUrl(null);
        setFileInfo('');
      }
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleRemoveClick = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setProgress(0);
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setFileInfo('');
    if (onRemove) {
      await onRemove();
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, color: '#0F172A' }}>
        {label}
      </Typography>

      <Box
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !uploading) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const droppedFile = e.dataTransfer.files?.[0] || null;
          void handleSelectedFile(droppedFile);
        }}
        onClick={() => {
          if (!disabled && !uploading) inputRef.current?.click();
        }}
        sx={{
          border: '1.5px dashed',
          borderColor: dragging ? '#0F766E' : '#CBD5E1',
          backgroundColor: dragging ? '#F0FDFA' : '#F8FAFC',
          borderRadius: 2,
          p: 2,
          textAlign: 'center',
          cursor: disabled || uploading ? 'not-allowed' : 'pointer',
          transition: 'border-color 150ms ease, background-color 150ms ease',
        }}
      >
        <input
          ref={inputRef}
          type="file"
          hidden
          accept="image/jpeg,image/png,image/webp"
          disabled={disabled || uploading}
          onChange={(e) => void handleSelectedFile(e.target.files?.[0] || null)}
        />

        {previewUrl ? (
          <Box
            sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.25 }}
            onClick={(e) => e.stopPropagation()}
          >
            <Box
              component="img"
              src={previewUrl}
              alt="Selected image preview"
              sx={{
                maxWidth: '100%',
                maxHeight: 160,
                objectFit: 'contain',
                borderRadius: 1.5,
                border: '1px solid #E2E8F0',
                backgroundColor: '#FFFFFF',
              }}
            />
            {fileInfo && (
              <Typography variant="caption" color="text.secondary">
                {fileInfo}
              </Typography>
            )}
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<SwapHorizOutlinedIcon fontSize="small" />}
                disabled={disabled || uploading}
                onClick={() => inputRef.current?.click()}
              >
                Replace
              </Button>
              {onRemove && (
                <Button
                  size="small"
                  color="error"
                  variant="outlined"
                  startIcon={<DeleteOutlineOutlinedIcon fontSize="small" />}
                  disabled={disabled || uploading}
                  onClick={() => void handleRemoveClick()}
                >
                  Remove
                </Button>
              )}
            </Box>
          </Box>
        ) : (
          <Box sx={{ py: 1 }}>
            <CloudUploadOutlinedIcon sx={{ fontSize: 32, color: '#0F766E', mb: 0.75 }} />
            <Typography variant="body2" sx={{ fontWeight: 600, color: '#0F172A' }}>
              Click to select or drag and drop image
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {helperText}
            </Typography>
          </Box>
        )}
      </Box>

      {uploading && (
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
            <Typography variant="caption" color="text.secondary">
              Uploading securely to Cloudinary...
            </Typography>
            <Typography variant="caption" sx={{ fontWeight: 600 }}>
              {progress}%
            </Typography>
          </Box>
          <LinearProgress variant="determinate" value={progress} sx={{ borderRadius: 1 }} />
        </Box>
      )}

      {successMsg && !errorMsg && (
        <Alert severity="success" icon={<CheckCircleOutlineIcon fontSize="small" />}>
          {successMsg}
        </Alert>
      )}

      {errorMsg && <Alert severity="error">{errorMsg}</Alert>}
    </Box>
  );
};
