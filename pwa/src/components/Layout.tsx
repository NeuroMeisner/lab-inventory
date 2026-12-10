import { useEffect, useState } from 'react'
import {
  Alert, AppBar, Avatar, BottomNavigation, BottomNavigationAction, Box, Chip, Container, Divider,
  IconButton, ListItemIcon, Menu, MenuItem, Paper, Toolbar, Typography,
} from '@mui/material'
import CloudOffIcon from '@mui/icons-material/CloudOff'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import HomeIcon from '@mui/icons-material/Home'
import SearchIcon from '@mui/icons-material/Search'
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart'
import CategoryIcon from '@mui/icons-material/Category'
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner'
import LogoutIcon from '@mui/icons-material/Logout'
import LinkIcon from '@mui/icons-material/Link'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../store/auth'
import { useOutboxStore } from '../store/outbox'
import { useServerMeta } from '../hooks/useServerMeta'
import OutboxManager from './OutboxManager'
import { api } from '../api/client'
import MapIcon from '@mui/icons-material/Map'

const NAV_ITEMS = [
  { label: 'Home', icon: <HomeIcon />, value: '/' },
  { label: 'Search', icon: <SearchIcon />, value: '/search' },
  { label: 'Map', icon: <MapIcon />, value: '/map' },  
  { label: 'Scan', icon: <QrCodeScannerIcon sx={{ fontSize: 30 }} />, value: '/scan', primary: true },
  { label: 'Orders', icon: <ShoppingCartIcon />, value: '/orders' },
  { label: 'My stock', icon: <CategoryIcon />, value: '/my-packages' },
]

export default function Layout() {
  const navigate = useNavigate()
  const location = useLocation()
  const user = useAuthStore((s) => s.user)
  const logout = useAuthStore((s) => s.logout)
  const outboxCount = useOutboxStore((s) => s.items.length)
  const failedCount = useOutboxStore((s) => s.failed.length)
  const [outboxOpen, setOutboxOpen] = useState(false)
  const meta = useServerMeta()
  const [online, setOnline] = useState(navigator.onLine)
  const [menuAnchor, setMenuAnchor] = useState<null | HTMLElement>(null)

  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])

  const activeValue =
    NAV_ITEMS.find((n) => n.value === location.pathname)?.value ??
    NAV_ITEMS.find((n) => n.value !== '/' && location.pathname.startsWith(n.value))?.value ??
    (location.pathname === '/' ? '/' : false)

  const initials = (user?.full_name ?? user?.google_email ?? '?')
    .split(' ').map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()

  return (
    <Box sx={{ pb: 12, minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="sticky" elevation={0}>
        <Toolbar variant="dense" sx={{ gap: 1 }}>
          <Typography fontWeight={800} sx={{ flexGrow: 1, cursor: 'pointer' }} onClick={() => navigate('/')}>
            Lab Inventory
          </Typography>
          {!online && <Chip size="small" color="warning" icon={<CloudOffIcon />} label="Offline" />}
          {outboxCount + failedCount > 0 && (
            <Chip
              size="small"
              color={failedCount > 0 ? 'error' : 'secondary'}
              icon={<UploadFileIcon />}
              label={outboxCount + failedCount}
              onClick={() => setOutboxOpen(true)}
              sx={{ cursor: 'pointer' }}
            />
          )}
          <IconButton onClick={(e) => setMenuAnchor(e.currentTarget)} size="small" aria-label="Account menu">
            <Avatar sx={{ width: 32, height: 32, bgcolor: 'secondary.main', fontSize: 14 }}>{initials}</Avatar>
          </IconButton>
          <Menu anchorEl={menuAnchor} open={!!menuAnchor} onClose={() => setMenuAnchor(null)}>
            <MenuItem disabled sx={{ opacity: '1 !important' }}>
              <Box>
                <Typography variant="body2" fontWeight={700}>{user?.full_name}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {user?.google_email} {user?.role === 'admin' ? '· admin' : ''}
                </Typography>
              </Box>
            </MenuItem>
            <Divider />
            <MenuItem onClick={() => { setMenuAnchor(null); navigate('/link-telegram') }}>
              <ListItemIcon><LinkIcon fontSize="small" /></ListItemIcon> Link Telegram
            </MenuItem>
            <MenuItem onClick={async () => {
              setMenuAnchor(null)
              try { await api.post('/users/me/logout-all') } catch { /* сессия уже невалидна */ }
              logout()
              navigate('/login')
            }}>
              <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon> Log out everywhere
            </MenuItem>
            <MenuItem onClick={() => { setMenuAnchor(null); logout(); navigate('/login') }}>
              <ListItemIcon><LogoutIcon fontSize="small" /></ListItemIcon> Logout
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      {meta?.dev_mode && (
        <Alert severity="error" square sx={{ borderRadius: 0, fontWeight: 700 }}>
          DEVELOPMENT MODE — Google sign-in is not connected. Not for real work.
        </Alert>
      )}

      {import.meta.env.VITE_DEMO_MODE === 'true' && (
        <Alert
          severity="info"
          square
          sx={{ borderRadius: 0, fontWeight: 800, bgcolor: 'secondary.main', color: 'secondary.contrastText' }}
        >
          DEMO DATA — training environment. Data is not real and can be reset.
        </Alert>
      )}

      {!online && (
        <Alert severity="warning" square sx={{ borderRadius: 0 }}>
          Offline — changes will sync automatically when connection returns.
        </Alert>
      )}

      <Container maxWidth="md" sx={{ pt: 2 }}>
        <Outlet />
      </Container>

      <Paper
        sx={{
          position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 1100,
          pb: 'env(safe-area-inset-bottom)',
        }}
        elevation={10}
      >
        <BottomNavigation
          value={activeValue}
          onChange={(_, v) => { if (typeof v === 'string') navigate(v) }}
          showLabels
        >
          {NAV_ITEMS.map((item) =>
            item.primary ? (
              <BottomNavigationAction
                key={item.value}
                label={item.label}
                icon={item.icon}
                value={item.value}
                sx={{
                  '& .MuiBottomNavigationAction-label': { fontWeight: 700 },
                  '& .MuiSvgIcon-root': { color: 'secondary.main' },
                }}
              />
            ) : (
              <BottomNavigationAction key={item.value} label={item.label} icon={item.icon} value={item.value} />
            ),
          )}
        </BottomNavigation>
      </Paper>

      <OutboxManager open={outboxOpen} onClose={() => setOutboxOpen(false)} />
    </Box>
  )
}