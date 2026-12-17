import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert, Autocomplete, Avatar, Box, Button, Card, CardContent, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, IconButton, LinearProgress,
  Paper, Skeleton, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material'
import FactCheckRoundedIcon from '@mui/icons-material/FactCheckRounded'
import AddRoundedIcon from '@mui/icons-material/AddRounded'
import QrCodeScannerRoundedIcon from '@mui/icons-material/QrCodeScannerRounded'
import PlaceRoundedIcon from '@mui/icons-material/PlaceRounded'
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded'
import { useNavigate } from 'react-router-dom'
import { api, errorDetail } from '../api/client'
import type { InventorySessionListItem, LocationInfo } from '../api/types'
import { useAuthStore } from '../store/auth'
import Scanner from '../components/Scanner'
import { parseLocationQr } from '../utils/gs1'
import { formatDate } from '../utils/files'

const STATUSES = ['open', 'closed', 'cancelled'] as const

const STATUS_LABEL: Record<string, string> = {
  open: 'Open', closed: 'Closed', cancelled: 'Cancelled',
}
const STATUS_COLOR: Record<string, 'success' | 'default' | 'warning'> = {
  open: 'success', closed: 'default', cancelled: 'warning',
}

export default function InventoryPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isAdmin = user?.role === 'admin'

  const [items, setItems] = useState<InventorySessionListItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState(0)

  const [locations, setLocations] = useState<LocationInfo[]>([])
  const [openDialog, setOpenDialog] = useState(false)
  const [scope, setScope] = useState('')
  const [note, setNote] = useState('')
  const [creating, setCreating] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true); setError(null)
    api.get('/inventory/sessions', { params: { status: STATUSES[tab], limit: 100 } })
      .then((r) => setItems(r.data))
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [tab])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    api.get('/locations').then((r) => setLocations(r.data)).catch(() => {})
  }, [])

  const scopeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const l of locations) {
      const parts = l.code.split('-')
      if (parts[0]) set.add(parts[0])
      if (parts.length >= 2) set.add(`${parts[0]}-${parts[1]}`)
      set.add(l.code)
    }
    return Array.from(set).sort()
  }, [locations])

  const create = async () => {
    if (!scope.trim()) return
    setCreating(true); setError(null)
    try {
      const { data } = await api.post('/inventory/sessions', {
        scope: scope.trim().toUpperCase(),
        note: note.trim() || null,
      })
      setOpenDialog(false); setScope(''); setNote('')
      navigate(`/inventory/${data.id}`)
    } catch (e) {
      setError(errorDetail(e))
    } finally {
      setCreating(false)
    }
  }

  const onScan = (text: string) => {
    const loc = parseLocationQr(text)
    if (!loc) { setScanError('This is not a location QR code (expected LOC:…)'); return }
    setScope(loc)
    setScanError(null)
    setScanOpen(false)
    setOpenDialog(true)
  }

  return (
    <Stack spacing={2.5}>
      <Box sx={{
        p: 2.5, borderRadius: 4, color: '#fff', position: 'relative', overflow: 'hidden', boxShadow: 4,
        background: 'linear-gradient(135deg, #1b5e20 0%, #2e7d32 45%, #00695c 100%)',
      }}>
        <Box sx={{
          position: 'absolute', inset: 0, opacity: 0.18, pointerEvents: 'none',
          background: 'radial-gradient(520px 210px at 90% -35%, #fff 0%, transparent 70%)',
        }} />
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ position: 'relative' }} flexWrap="wrap" useFlexGap>
          <Avatar sx={{ bgcolor: 'rgba(255,255,255,0.2)', width: 52, height: 52 }}>
            <FactCheckRoundedIcon />
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 180 }}>
            <Typography variant="h5" fontWeight={800}>Inventory</Typography>
            <Typography variant="body2" sx={{ opacity: 0.9 }}>
              Count what is actually on the shelf and reconcile the differences
            </Typography>
          </Box>
          {isAdmin && (
            <Button
              variant="contained" color="inherit"
              startIcon={<AddRoundedIcon />}
              onClick={() => { setScope(''); setNote(''); setError(null); setOpenDialog(true) }}
              sx={{ color: '#1b5e20', fontWeight: 700 }}
            >
              New session
            </Button>
          )}
        </Stack>
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      <Paper variant="outlined" sx={{ borderRadius: 3 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth">
          <Tab label="Open" />
          <Tab label="Closed" />
          <Tab label="Cancelled" />
        </Tabs>
      </Paper>

      {loading && (
        <Stack spacing={1.5}>
          {[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={104} sx={{ borderRadius: 3 }} />)}
        </Stack>
      )}

      {!loading && items.length === 0 && (
        <Alert severity="info">
          {tab === 0
            ? isAdmin
              ? 'No open sessions. Start one by picking a room, a piece of furniture or a single shelf.'
              : 'No open sessions yet. An administrator starts the count.'
            : `No ${STATUS_LABEL[STATUSES[tab]].toLowerCase()} sessions.`}
        </Alert>
      )}

      {!loading && items.length > 0 && (
        <Stack spacing={1.5}>
          {items.map((s) => {
            const pct = s.lines_total ? Math.round((s.counted / s.lines_total) * 100) : 0
            return (
              <Card
                key={s.id} variant="outlined"
                onClick={() => navigate(`/inventory/${s.id}`)}
                sx={{
                  borderRadius: 3, cursor: 'pointer', transition: 'box-shadow .12s, transform .12s',
                  '&:hover': { boxShadow: 4, transform: 'translateY(-2px)' },
                }}
              >
                <CardContent>
                  <Stack direction="row" spacing={1.5} alignItems="flex-start">
                    <Avatar variant="rounded" sx={{ bgcolor: '#2e7d32', width: 46, height: 46, flexShrink: 0 }}>
                      <PlaceRoundedIcon />
                    </Avatar>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Typography fontWeight={800}>{s.scope}</Typography>
                        <Chip size="small" color={STATUS_COLOR[s.status]} label={STATUS_LABEL[s.status] ?? s.status} />
                        <Chip size="small" variant="outlined" label={`#${s.id}`} />
                        {s.discrepancies > 0 && (
                          <Chip size="small" color="warning" icon={<WarningAmberRoundedIcon />} label={`${s.discrepancies} diff`} />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        Started {formatDate(s.started_at)}
                        {s.closed_at ? ` · closed ${formatDate(s.closed_at)}` : ''}
                        {s.note ? ` · ${s.note}` : ''}
                      </Typography>
                      <Box sx={{ mt: 1 }}>
                        <LinearProgress
                          variant="determinate" value={pct}
                          color={s.status === 'open' ? 'success' : 'inherit'}
                          sx={{ height: 8, borderRadius: 4 }}
                        />
                        <Typography variant="caption" color="text.secondary">
                          {s.counted} of {s.lines_total} counted · {pct}%
                        </Typography>
                      </Box>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            )
          })}
        </Stack>
      )}

      <Dialog open={openDialog} onClose={() => { if (!creating) setOpenDialog(false) }} fullWidth maxWidth="xs">
        <DialogTitle>New inventory session</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Autocomplete
              freeSolo fullWidth
              options={scopeOptions}
              inputValue={scope}
              onInputChange={(_, v) => setScope(v.toUpperCase())}
              renderInput={(p) => (
                <TextField
                  {...p} label="Scope" placeholder="L002-C01"
                  helperText="Room (L002), furniture (L002-C01) or a single shelf (L002-C01-03)"
                />
              )}
            />
            <Button
              variant="outlined" startIcon={<QrCodeScannerRoundedIcon />}
              onClick={() => { setOpenDialog(false); setScanError(null); setScanOpen(true) }}
            >
              Scan location QR
            </Button>
            <TextField
              fullWidth multiline minRows={2} label="Note (optional)"
              value={note} onChange={(e) => setNote(e.target.value)}
            />
            <Alert severity="info">
              Expected amounts are snapshotted at the moment the session opens.
            </Alert>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setOpenDialog(false)} disabled={creating}>Cancel</Button>
          <Button variant="contained" onClick={create} disabled={!scope.trim() || creating}>
            {creating ? 'Opening…' : 'Open session'}
          </Button>
        </DialogActions>
      </Dialog>

      {scanOpen && (
        <Dialog open onClose={() => setScanOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>Scan a location QR</DialogTitle>
          <DialogContent>
            <Stack spacing={1.5}>
              {scanError && <Alert severity="error" onClose={() => setScanError(null)}>{scanError}</Alert>}
              <Scanner
                hint="Point at the location label (LOC:…)"
                onResult={onScan}
                onCancel={() => setScanOpen(false)}
              />
            </Stack>
          </DialogContent>
        </Dialog>
      )}
    </Stack>
  )
}