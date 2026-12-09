import React, { useState } from 'react';
import {
  AppBar,
  Avatar,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
  Toolbar,
  Typography,
  Alert,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import LockResetOutlinedIcon from '@mui/icons-material/LockResetOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import type { RootState } from '../../store';
import { clearAuth, setUser } from '../../store/slices/authSlice';
import {
  useAuthorizeProviderLogoUploadMutation,
  useChangePasswordMutation,
  useLogoutMutation,
  useRemoveProviderLogoMutation,
  useSaveProviderLogoMutation,
} from '../../store/api/billingApi';
import { NotificationMenu } from '../common/NotificationMenu';
import { CloudinaryImageUpload } from '../common/CloudinaryImageUpload';
import { formatDisplayPhone } from '../../lib/utils/phone';

export interface NavItem {
  label: string;
  path: string;
  icon: React.ReactNode;
}

interface AppShellProps {
  title: string;
  breadcrumbs?: string[];
  navItems: NavItem[];
  children: React.ReactNode;
}

const EXPANDED_WIDTH = 248;
const COLLAPSED_WIDTH = 72;

export const AppShell: React.FC<AppShellProps> = ({
  title,
  breadcrumbs,
  navItems,
  children,
}) => {
  const user = useSelector((s: RootState) => s.auth.user);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const [logout] = useLogoutMutation();
  const [changePassword, { isLoading: changingPw }] = useChangePasswordMutation();
  const [authorizeLogoUpload] = useAuthorizeProviderLogoUploadMutation();
  const [saveProviderLogo] = useSaveProviderLogoMutation();
  const [removeProviderLogo] = useRemoveProviderLogoMutation();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  const [logoError, setLogoError] = useState('');
  const [logoSuccess, setLogoSuccess] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState('');
  const [pwSuccess, setPwSuccess] = useState('');

  const drawerWidth = collapsed ? COLLAPSED_WIDTH : EXPANDED_WIDTH;

  const handleLogout = async () => {
    setProfileAnchor(null);
    await logout();
    dispatch(clearAuth());
    navigate(user?.role === 'SUPER_ADMIN' ? '/superadmin/login' : '/login');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwSuccess('');
    try {
      await changePassword({ currentPassword, newPassword }).unwrap();
      setPwSuccess('Password updated successfully.');
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      setPwError(err?.data?.error || 'Failed to update password');
    }
  };

  const renderNavContent = (isMobile: boolean) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Box
        sx={{
          height: 64,
          px: collapsed && !isMobile ? 1.5 : 2.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed && !isMobile ? 'center' : 'space-between',
          borderBottom: '1px solid #E2E8F0',
        }}
      >
        {(!collapsed || isMobile) && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
            {user?.providerLogo && (
              <Box
                component="img"
                src={user.providerLogo}
                alt={user.providerName || 'Provider logo'}
                sx={{ width: 28, height: 28, borderRadius: 1, objectFit: 'cover', flexShrink: 0 }}
              />
            )}
            <Typography
              variant="h6"
              sx={{
                fontWeight: 700,
                color: '#0F172A',
                fontSize: '1.05rem',
                whiteSpace: 'nowrap',
              }}
              noWrap
            >
              NetBill Pro
            </Typography>
          </Box>
        )}
        {!isMobile && (
          <IconButton
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            size="small"
            onClick={() => setCollapsed((v) => !v)}
          >
            <ChevronLeftIcon
              sx={{
                transform: collapsed ? 'rotate(180deg)' : 'none',
                transition: 'transform 160ms ease',
              }}
            />
          </IconButton>
        )}
      </Box>

      <List sx={{ px: 1.25, py: 1.5, flex: 1 }}>
        {navItems.map((item) => {
          const isRoot =
            item.path === '/superadmin' ||
            item.path === '/provider' ||
            item.path === '/worker';
          const active = isRoot
            ? location.pathname === item.path
            : location.pathname.startsWith(item.path);

          return (
            <ListItemButton
              key={item.path}
              selected={active}
              onClick={() => {
                navigate(item.path);
                if (isMobile) setMobileOpen(false);
              }}
              sx={{
                borderRadius: 2,
                mb: 0.5,
                minHeight: 42,
                justifyContent: collapsed && !isMobile ? 'center' : 'flex-start',
                px: collapsed && !isMobile ? 1.25 : 1.75,
                '&.Mui-selected': {
                  backgroundColor: '#CCFBF1',
                  color: '#0F766E',
                  '& .MuiListItemIcon-root': { color: '#0F766E' },
                  '&:hover': { backgroundColor: '#99F6E4' },
                },
              }}
            >
              <ListItemIcon
                sx={{
                  minWidth: collapsed && !isMobile ? 0 : 36,
                  color: active ? '#0F766E' : '#475569',
                }}
              >
                {item.icon}
              </ListItemIcon>
              {(!collapsed || isMobile) && (
                <ListItemText
                  primary={item.label}
                  slotProps={{
                    primary: {
                      noWrap: true,
                      sx: {
                        fontSize: '0.875rem',
                        fontWeight: active ? 600 : 500,
                      },
                    },
                  }}
                />
              )}
            </ListItemButton>
          );
        })}
      </List>

      {(!collapsed || isMobile) && user && (
        <Box sx={{ p: 2, borderTop: '1px solid #E2E8F0' }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }} noWrap>
            {user.providerName || 'Platform Administration'}
          </Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
            {user.name}
          </Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            {formatDisplayPhone(user.phone)}
          </Typography>
        </Box>
      )}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', backgroundColor: '#F8FAFC' }}>
      {/* Mobile Drawer */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { width: EXPANDED_WIDTH, borderRight: '1px solid #E2E8F0' },
        }}
      >
        {renderNavContent(true)}
      </Drawer>

      {/* Desktop Sidebar */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          width: drawerWidth,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            width: drawerWidth,
            boxSizing: 'border-box',
            borderRight: '1px solid #E2E8F0',
            backgroundColor: '#FFFFFF',
            transition: 'width 160ms ease',
            overflowX: 'hidden',
          },
        }}
        open
      >
        {renderNavContent(false)}
      </Drawer>

      {/* Main Content */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <AppBar
          position="sticky"
          color="inherit"
          sx={{
            backgroundColor: '#FFFFFF',
            borderBottom: '1px solid #E2E8F0',
            borderTop: 0,
            borderLeft: 0,
            borderRight: 0,
          }}
        >
          <Toolbar sx={{ minHeight: 64, px: { xs: 2, md: 3 }, justifyContent: 'space-between' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0 }}>
              <IconButton
                aria-label="Open navigation"
                edge="start"
                onClick={() => setMobileOpen(true)}
                sx={{ display: { md: 'none' } }}
              >
                <MenuIcon />
              </IconButton>
              <Box sx={{ minWidth: 0 }}>
                {breadcrumbs && breadcrumbs.length > 0 && (
                  <Typography
                    variant="caption"
                    color="text.secondary"
                    sx={{ display: 'block', lineHeight: 1.2 }}
                    noWrap
                  >
                    {breadcrumbs.join(' / ')}
                  </Typography>
                )}
                <Typography variant="h6" sx={{ fontSize: '1.05rem', fontWeight: 700 }} noWrap>
                  {title}
                </Typography>
              </Box>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              {user && <NotificationMenu role={user.role} />}
              <Button
                onClick={(e) => setProfileAnchor(e.currentTarget)}
                sx={{
                  color: '#0F172A',
                  px: 1,
                  minWidth: 0,
                  gap: 1,
                }}
                aria-label="Account menu"
              >
                <Avatar
                  sx={{
                    width: 32,
                    height: 32,
                    bgcolor: '#0F766E',
                    fontSize: '0.85rem',
                    fontWeight: 700,
                  }}
                >
                  {user?.name?.charAt(0).toUpperCase() || 'U'}
                </Avatar>
                <Typography
                  variant="body2"
                  sx={{ fontWeight: 600, display: { xs: 'none', sm: 'block' } }}
                >
                  {user?.name}
                </Typography>
              </Button>
            </Box>
          </Toolbar>
        </AppBar>

        <Menu
          anchorEl={profileAnchor}
          open={Boolean(profileAnchor)}
          onClose={() => setProfileAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          <Box sx={{ px: 2, py: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {user?.name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {user?.role?.replace('_', ' ')} · {formatDisplayPhone(user?.phone || '')}
            </Typography>
          </Box>
          <Divider />
          {user?.role === 'PROVIDER_ADMIN' && (
            <MenuItem
              onClick={() => {
                setProfileAnchor(null);
                setLogoError('');
                setLogoSuccess('');
                setLogoOpen(true);
              }}
            >
              <ListItemIcon>
                <ImageOutlinedIcon fontSize="small" />
              </ListItemIcon>
              Provider Logo
            </MenuItem>
          )}
          <MenuItem
            onClick={() => {
              setProfileAnchor(null);
              setPwOpen(true);
            }}
          >
            <ListItemIcon>
              <LockResetOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Change Password
          </MenuItem>
          <MenuItem onClick={handleLogout}>
            <ListItemIcon>
              <LogoutOutlinedIcon fontSize="small" />
            </ListItemIcon>
            Sign Out
          </MenuItem>
        </Menu>

        <Box component="main" sx={{ flex: 1, p: { xs: 2, md: 3 }, maxWidth: 1440, width: '100%', mx: 'auto' }}>
          {children}
        </Box>
      </Box>

      {/* Provider Logo & Branding Dialog */}
      <Dialog open={logoOpen} onClose={() => setLogoOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Provider Logo & Branding</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
          {logoError && <Alert severity="error">{logoError}</Alert>}
          {logoSuccess && <Alert severity="success">{logoSuccess}</Alert>}
          <CloudinaryImageUpload
            label="Business Logo"
            helperText="Displayed on your customer billing portal and dashboard (JPG/PNG/WebP, max 5 MB)"
            existingImageUrl={user?.providerLogo || null}
            onRequestUploadAuth={(meta) => authorizeLogoUpload(meta).unwrap()}
            onUploaded={async (uploaded) => {
              setLogoError('');
              setLogoSuccess('');
              try {
                const res = await saveProviderLogo({
                  uploadTicketId: uploaded.uploadTicketId,
                  publicId: uploaded.publicId,
                }).unwrap();
                if (user) {
                  dispatch(setUser({ ...user, providerLogo: res.logo }));
                }
                setLogoSuccess('Provider logo updated.');
              } catch (err: any) {
                setLogoError(err?.data?.error || 'Failed to save provider logo.');
              }
            }}
            onRemove={
              user?.providerLogo
                ? async () => {
                    setLogoError('');
                    setLogoSuccess('');
                    try {
                      await removeProviderLogo().unwrap();
                      if (user) {
                        dispatch(setUser({ ...user, providerLogo: null }));
                      }
                      setLogoSuccess('Provider logo removed.');
                    } catch (err: any) {
                      setLogoError(err?.data?.error || 'Failed to remove provider logo.');
                    }
                  }
                : undefined
            }
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setLogoOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>

      {/* Change Password Dialog */}
      <Dialog open={pwOpen} onClose={() => setPwOpen(false)} maxWidth="xs" fullWidth>
        <form onSubmit={handleChangePassword}>
          <DialogTitle>Change Password</DialogTitle>
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {pwError && <Alert severity="error">{pwError}</Alert>}
            {pwSuccess && <Alert severity="success">{pwSuccess}</Alert>}
            <TextField
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              fullWidth
            />
            <TextField
              label="New Password (min 8 chars)"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              fullWidth
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2 }}>
            <Button onClick={() => setPwOpen(false)}>Close</Button>
            <Button type="submit" variant="contained" disabled={changingPw}>
              Update Password
            </Button>
          </DialogActions>
        </form>
      </Dialog>
    </Box>
  );
};
