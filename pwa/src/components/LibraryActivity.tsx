import { useCallback, useEffect, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Avatar, Box, Button, Chip,
  CircularProgress, Stack, TextField, Typography,
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import VisibilityRoundedIcon from '@mui/icons-material/VisibilityRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import { api, errorDetail } from '../api/client'
import type { LibraryView } from '../api/types'

const scrollbar = {
  '&::-webkit-scrollbar': { width: 10 },
  '&::-webkit-scrollbar-track': { bgcolor: 'rgba(69,39,160,0.07)' },
  '&::-webkit-scrollbar-thumb': {
    bgcolor: 'rgba(69,39,160,0.42)', borderRadius: 8,
    border: '2px solid transparent', backgroundClip: 'content-box',
  },
  scrollbarWidth: 'thin',
} as const

export default function LibraryActivity() {
  const [rows, setRows] = useState<LibraryView[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const load = useCallback(() => {
    setLoading(true); setError(null)
    api.get('/library/views', { params: { limit: 200 } })
      .then((r) => { setRows(r.data); setLoaded(true) })
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const q = filter.trim().toLowerCase()
  const visible = q
    ? rows.filter((r) => `${r.document_title ?? ''} ${r.user_name ?? ''}`.toLowerCase().includes(q))
    : rows

  const opens = rows.filter((r) => r.kind === 'view').length
  const downloads = rows.length - opens

  return (
    <Accordion defaultExpanded={false} variant="outlined" disableGutters onChange={(_, open) => { if (open && !loaded) load() }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <HistoryRoundedIcon fontSize="small" color="action" />
          <Typography fontWeight={800}>Access log</Typography>
          <Chip size="small" icon={<VisibilityRoundedIcon />} label={`${opens} opens`} />
          <Chip size="small" color="primary" icon={<DownloadRoundedIcon />} label={`${downloads} downloads`} />
        </Stack>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0 }}>
        <Stack spacing={1.25}>
          {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
          <Stack direction="row" spacing={1}>
            <TextField
              size="small" fullWidth placeholder="Filter by document or person"
              value={filter} onChange={(e) => setFilter(e.target.value)}
            />
            <Button startIcon={<RefreshRoundedIcon />} onClick={load} disabled={loading}>Refresh</Button>
          </Stack>

          {loading && <Stack direction="row" spacing={1} alignItems="center"><CircularProgress size={20} /><Typography variant="body2" color="text.secondary">Loading…</Typography></Stack>}

          {!loading && visible.length === 0 && (
            <Alert severity="info">Nothing recorded yet.</Alert>
          )}

          <Box sx={{ maxHeight: 360, overflow: 'auto', pr: 0.5, ...scrollbar }}>
            <Stack spacing={0.75}>
              {visible.map((v) => (
                <Stack
                  key={v.id} direction="row" spacing={1} alignItems="center"
                  sx={{ p: 1, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}
                >
                  <Avatar sx={{ width: 30, height: 30, bgcolor: v.kind === 'download' ? '#4527a0' : '#546e7a' }}>
                    {v.kind === 'download' ? <DownloadRoundedIcon sx={{ fontSize: 17 }} /> : <VisibilityRoundedIcon sx={{ fontSize: 17 }} />}
                  </Avatar>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700} noWrap>{v.document_title ?? '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {v.user_name ?? 'Unknown user'} · v{v.version} · {new Date(v.viewed_at).toLocaleString('en-GB')}
                    </Typography>
                  </Box>
                </Stack>
              ))}
            </Stack>
          </Box>
        </Stack>
      </AccordionDetails>
    </Accordion>
  )
}