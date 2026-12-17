import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Avatar, Box, Button, Checkbox,
  Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, IconButton, InputAdornment, LinearProgress, Paper, Skeleton, Stack,
  Switch, TextField, Tooltip, Typography,
} from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import QrCodeScannerRoundedIcon from '@mui/icons-material/QrCodeScannerRounded'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import CheckRoundedIcon from '@mui/icons-material/CheckRounded'
import DoneAllRoundedIcon from '@mui/icons-material/DoneAllRounded'
import CancelRoundedIcon from '@mui/icons-material/CancelRounded'
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded'
import PlaceRoundedIcon from '@mui/icons-material/PlaceRounded'
import { useNavigate, useParams } from 'react-router-dom'
import { api, errorDetail } from '../api/client'
import type { InventoryCloseResult, InventoryLine, InventorySessionDetail } from '../api/types'
import { useAuthStore } from '../store/auth'
import Scanner from '../components/Scanner'
import { parseDatamatrix } from '../utils/gs1'
import { formatQty } from '../utils/quantity'
import { successFeedback } from '../utils/sound'

const num = (v: number | string | null | undefined) => Number(v ?? 0)

type LineState = 'pending' | 'match' | 'diff'

function lineState(l: InventoryLine): LineState {
  if (l.counted_amount == null) return 'pending'
  return num(l.counted_amount) === num(l.expected_amount) ? 'match' : 'diff'
}

const STATE_COLOR: Record<LineState, string> = {
  pending: 'divider', match: '#2e7d32', diff: '#ef6c00',
}

export default function InventorySessionPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isAdmin = user?.role === 'admin'

  const [session, setSession] = useState<InventorySessionDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [drafts, setDrafts] = useState<Record<number, string>>({})
  const [busyId, setBusyId] = useState<number | null>(null)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [expanded, setExpanded] = useState<string[]>([])
  const [onlyDiff, setOnlyDiff] = useState(false)

  const [scanOpen, setScanOpen] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)

  const [closeOpen, setCloseOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [zeroMissing, setZeroMissing] = useState(false)
  const [closing, setClosing] = useState(false)
  const [result, setResult] = useState<InventoryCloseResult | null>(null)
  const [cancelOpen, setCancelOpen] = useState(false)

  const applySession = useCallback((data: InventorySessionDetail) => {
    setSession(data)
    setDrafts((prev) => {
      const next: Record<number, string> = { ...prev }
      for (const l of data.lines) {
        if (next[l.package_id] === undefined) {
          next[l.package_id] = l.counted_amount != null ? String(num(l.counted_amount)) : ''
        }
      }
      return next
    })
  }, [])

  const load = useCallback(() => {
    if (!id) return
    setLoading(true); setError(null)
    api.get(`/inventory/sessions/${id}`)
      .then((r) => {
        applySession(r.data)
        const groups = Array.from(new Set(r.data.lines.map((l: InventoryLine) => l.location ?? '—')))
        setExpanded(groups)
      })
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [id, applySession])

  useEffect(() => { load() }, [load])

  const isOpen = session?.status === 'open'

  const stats = useMemo(() => {
    const lines = session?.lines ?? []
    const counted = lines.filter((l) => l.counted_amount != null).length
    const diff = lines.filter((l) => lineState(l) === 'diff').length
    return { total: lines.length, counted, diff, uncounted: lines.length - counted }
  }, [session])

  const groups = useMemo(() => {
    const map = new Map<string, InventoryLine[]>()
    for (const l of session?.lines ?? []) {
      if (onlyDiff && lineState(l) !== 'diff') continue
      const key = l.location ?? '—'
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(l)
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [session, onlyDiff])

  const save = async (line: InventoryLine, raw?: string) => {
    if (!session) return
    const value = (raw ?? drafts[line.package_id] ?? '').replace(',', '.').trim()
    if (value === '') { setError('Enter the counted amount'); return }
    const n = Number(value)
    if (!Number.isFinite(n) || n < 0) { setError('Amount must be a positive number'); return }
    if (line.tracking_mode === 'per_unit' && !Number.isInteger(n)) {
      setError('This item is counted in whole units'); return
    }
    setBusyId(line.package_id); setError(null)
    try {
      const { data } = await api.post(`/inventory/sessions/${session.id}/count`, {
        package_id: line.package_id, counted_amount: n,
      })
      applySession(data)
      setDrafts((p) => ({ ...p, [line.package_id]: String(n) }))
      successFeedback()
      setActiveId(null)
    } catch (e) {
      setError(errorDetail(e))
    } finally {
      setBusyId(null)
    }
  }

  const onScan = (text: string) => {
    const ref = parseDatamatrix(text)
    if (!ref.packageId) { setScanError('This is not a package DataMatrix'); return }
    const line = session?.lines.find((l) => l.package_id === ref.packageId)
    if (!line) {
      setScanError(`Package PKG-${String(ref.packageId).padStart(5, '0')} is not part of this session`)
      return
    }
    setScanError(null)
    setScanOpen(false)
    const key = line.location ?? '—'
    setExpanded((p) => (p.includes(key) ? p : [...p, key]))
    setOnlyDiff(false)
    setActiveId(line.package_id)
    setNotice(`Counted item selected: ${line.nomenclature_name ?? line.package_code}`)
    window.setTimeout(() => {
      document.getElementById(`count-input-${line.package_id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 120)
  }

  const close = async () => {
    if (!session) return
    setClosing(true); setError(null)
    try {
      const { data } = await api.post(`/inventory/sessions/${session.id}/close`, {
        reason: reason.trim(), apply_missing_as_zero: zeroMissing,
      })
      setResult(data)
      setCloseOpen(false); setReason(''); setZeroMissing(false)
      setNotice('Session closed')
      load()
    } catch (e) {
      setError(errorDetail(e))
    } finally {
      setClosing(false)
    }
  }

  const cancel = async () => {
    if (!session) return
    try {
      await api.post(`/inventory/sessions/${session.id}/cancel`)
      setCancelOpen(false); setNotice('Session cancelled without changes')
      load()
    } catch (e) { setError(errorDetail(e)) }
  }

  if (loading) {
    return (
      <Stack spacing={2}>
        <Skeleton variant="rounded" height={120} sx={{ borderRadius: 4 }} />
        <Skeleton variant="rounded" height={72} sx={{ borderRadius: 3 }} />
        {[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={96} sx={{ borderRadius: 3 }} />)}
      </Stack>
    )
  }

  if (!session) {
    return (
      <Stack spacing={2}>
        <Alert severity="error">{error ?? 'Session not found'}</Alert>
        <Button variant="contained" onClick={() => navigate('/inventory')}>Back to sessions</Button>
      </Stack>
    )
  }

  const pct = stats.total ? Math.round((stats.counted / stats.total) * 100) : 0

  return (
    <Stack spacing={2.5}>
      <Box sx={{
        p: 2.5, borderRadius: 4, color: '#fff', position: 'relative', overflow: 'hidden', boxShadow: 4,
        background: isOpen
          ? 'linear-gradient(135deg, #1b5e20 0%, #2e7d32 45%, #00695c 100%)'
          : 'linear-gradient(135deg, #263238 0%, #37474f 50%, #455a64 100%)',
      }}>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ position: 'relative' }}>
          <IconButton onClick={() => navigate('/inventory')} sx={{ color: '#fff' }} aria-label="Back">
            <ArrowBackRoundedIcon />
          </IconButton>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h5" fontWeight={800} noWrap>{session.scope}</Typography>
            <Typography variant="body2" sx={{ opacity: 0.9 }}>
              Session #{session.id} · {session.status}
              {session.note ? ` · ${session.note}` : ''}
            </Typography>
          </Box>
        </Stack>
        <Box sx={{ mt: 1.5, position: 'relative' }}>
          <LinearProgress
            variant="determinate" value={pct}
            sx={{ height: 9, borderRadius: 5, bgcolor: 'rgba(255,255,255,0.25)', '& .MuiLinearProgress-bar': { bgcolor: '#fff' } }}
          />
          <Stack direction="row" spacing={1} sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
            <Chip size="small" label={`${stats.counted}/${stats.total} counted`} sx={{ bgcolor: 'rgba(255,255,255,0.22)', color: '#fff', fontWeight: 700 }} />
            <Chip size="small" label={`${stats.diff} differences`} sx={{ bgcolor: 'rgba(255,255,255,0.22)', color: '#fff', fontWeight: 700 }} />
            <Chip size="small" label={`${stats.uncounted} left`} sx={{ bgcolor: 'rgba(255,255,255,0.22)', color: '#fff', fontWeight: 700 }} />
          </Stack>
        </Box>
      </Box>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}
      {result && (
        <Alert severity="success" onClose={() => setResult(null)}>
          Closed: <b>{result.corrections_applied}</b> correction{result.corrections_applied === 1 ? '' : 's'} written to the journal,
          {' '}<b>{result.skipped}</b> uncounted line{result.skipped === 1 ? '' : 's'} skipped.
        </Alert>
      )}

      {isOpen && (
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 3, position: 'sticky', top: 8, zIndex: 5, bgcolor: 'background.paper' }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Button variant="contained" startIcon={<QrCodeScannerRoundedIcon />} onClick={() => { setScanError(null); setScanOpen(true) }}>
              Scan item
            </Button>
            {isAdmin && (
              <>
                <Button
                  variant="outlined" color="success" startIcon={<DoneAllRoundedIcon />}
                  onClick={() => { setReason(''); setZeroMissing(false); setCloseOpen(true) }}
                >
                  Close session
                </Button>
                <Tooltip title="Cancel without applying any changes">
                  <IconButton color="error" onClick={() => setCancelOpen(true)}><CancelRoundedIcon /></IconButton>
                </Tooltip>
              </>
            )}
            <Box sx={{ flex: 1 }} />
            <FormControlLabel
              control={<Switch checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />}
              label={<Typography variant="body2">Differences only</Typography>}
            />
          </Stack>
        </Paper>
      )}

      {!isAdmin && isOpen && (
        <Alert severity="info">Count the items and save the numbers. An administrator closes the session.</Alert>
      )}

      {groups.length === 0 && (
        <Alert severity="info">{onlyDiff ? 'No differences found.' : 'No packages in this session.'}</Alert>
      )}

      {groups.map(([location, lines]) => (
        <Accordion
          key={location} disableGutters variant="outlined"
          expanded={expanded.includes(location)}
          onChange={(_, open) => setExpanded((p) => (open ? [...p, location] : p.filter((x) => x !== location)))}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <PlaceRoundedIcon fontSize="small" color="action" />
              <Typography fontWeight={800}>{location}</Typography>
              <Chip size="small" variant="outlined" label={`${lines.length} item${lines.length === 1 ? '' : 's'}`} />
              {lines.some((l) => lineState(l) === 'diff') && (
                <Chip size="small" color="warning" label={`${lines.filter((l) => lineState(l) === 'diff').length} diff`} />
              )}
            </Stack>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>
            <Stack spacing={1.25}>
              {lines.map((line) => {
                const state = lineState(line)
                const unit = line.unit ?? ''
                const discrete = line.tracking_mode === 'per_unit'
                const draft = drafts[line.package_id] ?? ''
                const busy = busyId === line.package_id
                return (
                  <Box
                    key={line.id}
                    sx={{
                      p: 1.5, borderRadius: 2.5, border: '1px solid',
                      borderColor: activeId === line.package_id ? 'secondary.main' : STATE_COLOR[state],
                      bgcolor: state === 'diff' ? 'rgba(239,108,0,0.06)' : 'background.paper',
                    }}
                  >
                    <Stack direction="row" spacing={1.25} alignItems="flex-start">
                      <Avatar variant="rounded" sx={{
                        width: 38, height: 38, flexShrink: 0,
                        bgcolor: state === 'match' ? '#2e7d32' : state === 'diff' ? '#ef6c00' : '#78909c',
                      }}>
                        {state === 'match' ? <CheckRoundedIcon fontSize="small" />
                          : state === 'diff' ? <WarningAmberRoundedIcon fontSize="small" />
                            : <Typography variant="caption" fontWeight={700}>{formatQty(line.expected_amount, unit)}</Typography>}
                      </Avatar>
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" fontWeight={700} sx={{ wordBreak: 'break-word' }}>
                          {line.nomenclature_name ?? 'Unknown item'}
                        </Typography>
                        <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.25 }}>
                          <Chip size="small" variant="outlined" label={line.package_code ?? `PKG-${line.package_id}`} />
                          <Typography variant="caption" color="text.secondary">
                            expected {formatQty(line.expected_amount, unit)} {unit}
                          </Typography>
                          {state === 'match' && <Chip size="small" color="success" label="matches" />}
                          {state === 'diff' && (
                            <Chip size="small" color="warning"
                              label={`${formatQty(line.counted_amount, unit)} ${unit} counted`} />
                          )}
                        </Stack>

                        {isOpen && (
                          <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1 }} flexWrap="wrap" useFlexGap>
                            <TextField
                              id={`count-input-${line.package_id}`}
                              size="small" type="text"
                              inputMode={discrete ? 'numeric' : 'decimal'}
                              label="Counted"
                              value={draft}
                              autoFocus={activeId === line.package_id}
                              onChange={(e) => setDrafts((p) => ({
                                ...p,
                                [line.package_id]: e.target.value.replace(discrete ? /[^0-9]/g : /[^0-9.,]/g, ''),
                              }))}
                              onKeyDown={(e) => { if (e.key === 'Enter') save(line) }}
                              InputProps={{ endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }}
                              sx={{ width: 150 }}
                            />
                            <Button
                              variant="contained" size="small" disabled={busy || draft === ''}
                              onClick={() => save(line)}
                            >
                              {busy ? <CircularProgress size={20} /> : 'Save'}
                            </Button>
                            <Button
                              size="small" variant="outlined" disabled={busy}
                              onClick={() => {
                                const v = String(num(line.expected_amount))
                                setDrafts((p) => ({ ...p, [line.package_id]: v }))
                                save(line, v)
                              }}
                            >
                              = expected
                            </Button>
                          </Stack>
                        )}
                      </Box>
                    </Stack>
                  </Box>
                )
              })}
            </Stack>
          </AccordionDetails>
        </Accordion>
      ))}

      {scanOpen && (
        <Dialog open onClose={() => setScanOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>Scan a package</DialogTitle>
          <DialogContent>
            <Stack spacing={1.5}>
              {scanError && <Alert severity="error" onClose={() => setScanError(null)}>{scanError}</Alert>}
              <Scanner
                hint="Point at the package DataMatrix"
                onResult={onScan}
                onCancel={() => setScanOpen(false)}
              />
            </Stack>
          </DialogContent>
        </Dialog>
      )}

      <Dialog open={closeOpen} onClose={() => { if (!closing) setCloseOpen(false) }} fullWidth maxWidth="xs">
        <DialogTitle>Close session #{session.id}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Divider />
            <Typography variant="body2">
              Counted: <b>{stats.counted}</b> of {stats.total} · differences: <b>{stats.diff}</b> · not counted: <b>{stats.uncounted}</b>
            </Typography>
            <TextField
              fullWidth multiline minRows={2} label="Reason (required)"
              placeholder="Scheduled shelf recount"
              value={reason} onChange={(e) => setReason(e.target.value)}
              helperText="Stored in the audit log with every correction"
            />
            <FormControlLabel
              control={<Checkbox checked={zeroMissing} onChange={(e) => setZeroMissing(e.target.checked)} />}
              label="Treat uncounted items as zero"
            />
            {zeroMissing && stats.uncounted > 0 && (
              <Alert severity="warning">
                {stats.uncounted} uncounted item{stats.uncounted === 1 ? '' : 's'} will be written down to zero.
              </Alert>
            )}
            <Alert severity="info">
              Differences become corrections in the journal. Existing entries are never edited.
            </Alert>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCloseOpen(false)} disabled={closing}>Cancel</Button>
          <Button variant="contained" color="success" onClick={close} disabled={reason.trim().length < 3 || closing}>
            {closing ? 'Closing…' : 'Close and apply'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Cancel session #{session.id}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            All counted numbers are discarded. No corrections are written and stock stays unchanged.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setCancelOpen(false)}>Keep session</Button>
          <Button color="error" variant="contained" onClick={cancel}>Cancel session</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}