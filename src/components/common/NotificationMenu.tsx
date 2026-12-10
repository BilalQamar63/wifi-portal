import React, { useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Popover,
  Typography,
} from '@mui/material';
import NotificationsOutlinedIcon from '@mui/icons-material/NotificationsOutlined';
import DoneAllOutlinedIcon from '@mui/icons-material/DoneAllOutlined';
import { useNavigate } from '../../lib/navigation';
import {
  useGetNotificationsQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from '../../store/api/billingApi';
import { formatKarachiDateTime } from '../../lib/utils/timezone';
import type { UserRole } from '../../store/slices/authSlice';

export const NotificationMenu: React.FC<{ role: UserRole }> = ({ role }) => {
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const navigate = useNavigate();
  const { data, refetch } = useGetNotificationsQuery(undefined, {
    pollingInterval: 30000,
  });
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead] = useMarkAllNotificationsReadMutation();

  useEffect(() => {
    const es = new EventSource('/api/notifications/stream', { withCredentials: true });
    es.addEventListener('notification', () => {
      void refetch();
    });
    return () => {
      es.close();
    };
  }, [refetch]);

  const unreadCount = data?.unreadCount || 0;
  const notifications = data?.notifications || [];

  const resolveLink = (n: any) => {
    if (role === 'SUPER_ADMIN') {
      if (n.relatedEntityType?.includes('Settlement')) return '/superadmin/settlements';
      if (n.relatedEntityType === 'Provider') return `/superadmin/providers`;
      return '/superadmin';
    }
    if (role === 'PROVIDER_ADMIN') {
      if (n.relatedEntityType === 'Payment') return '/provider/payments';
      if (n.relatedEntityType === 'CashHandover') return '/provider/handovers';
      if (n.relatedEntityType === 'Invoice') return '/provider/invoices';
      if (n.relatedEntityType === 'ProviderSettlementInvoice') return '/provider/settlements';
      return '/provider';
    }
    if (role === 'WORKER') {
      if (n.relatedEntityType === 'CashHandover') return '/worker/handovers';
      return '/worker';
    }
    return '/';
  };

  const handleClickItem = async (n: any) => {
    if (!n.isRead) {
      await markRead(n.id);
    }
    setAnchorEl(null);
    navigate(resolveLink(n));
  };

  return (
    <>
      <IconButton
        aria-label="Notifications"
        onClick={(e) => setAnchorEl(e.currentTarget)}
        size="medium"
      >
        <Badge badgeContent={unreadCount} color="error" max={99}>
          <NotificationsOutlinedIcon />
        </Badge>
      </IconButton>

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: { width: 360, maxWidth: '92vw', maxHeight: 460, display: 'flex', flexDirection: 'column' },
          },
        }}
      >
        <Box
          sx={{
            px: 2,
            py: 1.5,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            Notifications
          </Typography>
          {unreadCount > 0 && (
            <Button
              size="small"
              startIcon={<DoneAllOutlinedIcon fontSize="small" />}
              onClick={() => markAllRead()}
            >
              Mark all read
            </Button>
          )}
        </Box>
        <Divider />
        <List sx={{ p: 0, overflowY: 'auto', flex: 1 }}>
          {notifications.length === 0 ? (
            <Box sx={{ p: 3, textAlign: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                No notifications yet.
              </Typography>
            </Box>
          ) : (
            notifications.map((n: any) => (
              <ListItemButton
                key={n.id}
                onClick={() => handleClickItem(n)}
                sx={{
                  alignItems: 'flex-start',
                  backgroundColor: n.isRead ? 'transparent' : '#F0FDFA',
                  borderBottom: '1px solid #F1F5F9',
                }}
              >
                <ListItemText
                  primary={
                    <Typography variant="body2" sx={{ fontWeight: n.isRead ? 500 : 700 }}>
                      {n.title}
                    </Typography>
                  }
                  secondary={
                    <Box sx={{ mt: 0.25 }}>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {n.message}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
                        {formatKarachiDateTime(n.createdAt)}
                      </Typography>
                    </Box>
                  }
                />
              </ListItemButton>
            ))
          )}
        </List>
      </Popover>
    </>
  );
};
