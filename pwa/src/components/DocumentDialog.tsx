import { useEffect, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, AppBar, Avatar, Box, Button, Chip,
  CircularProgress, Dialog, Divider, IconButton, LinearProgress, Stack, Toolbar, Tooltip,
  Typography, useMediaQuery, useTheme,
} from '@mui/material'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import OpenInNewRoundedIcon from '@mui/icons-material/OpenInNewRounded'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import InsertDriveFileRoundedIcon from '@mui/icons-material/InsertDriveFileRounded'
import OfflinePinRoundedIcon from '@mui/icons-material/OfflinePinRounded'
import CloudDownloadRoundedIcon from '@mui/icons-material/CloudDownloadRounded'
import { api } from '../api/client'
import type { LibraryDocument, LibraryRevision, LibraryView } from '../api/types'
import { useAuthStore } from '../store/auth'
import {
  KIND_COLOR, KIND_LABEL, canPreview, fetchDocumentBlob, fileErrorDetail, fileKind,
  formatBytes, formatDate, saveBlob,
} from '../utils/files'
import { getOfflineBlob, removeOffline, saveOfflineCopy } from '../utils/libraryOffline'

const scrollbar = {
  '&::-webkit-scrollbar': { width: 10, height: 10 },
  '&::-webkit-scrollbar-track': { bgcolor: 'rgba(21,101,192,0.06)' },
  '&::-webkit-scrollbar-thumb': {
    bgcolor: 'rgba(21,101,192,0.38)', borderRadius: 8,
    border: '2px solid transparent', backgroundClip: 'content-box',
  },
  '&::-webkit-scrollbar-thumb:hover': { bgcolor: 'rgba(21,101,192,0.6)' },
  scrollbarWidth: 'thin',
  scrollbarColor: 'rgba(21,101,192,0.38) rgba(21,101,192,0.06)',
} as const

export default function DocumentDialog({
  doc, onClose, onOfflineChange,
}: { doc: LibraryDocument | null; onClose: () => void; onOfflineChange?: () => void }) {
  const theme = useTheme()
  const mobile = useMediaQuery(theme.breakpoints.down('sm'))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [revisions, setRevisions] = useState<LibraryRevision[] | null>(null)
  const [views, setViews] = useState<LibraryView[] | null>(null)
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const [offlineSaved, setOfflineSaved] = useState(false)
  const [usingOffline, setUsingOffline] = useState(false)
  const [offlineBusy, setOfflineBusy] = useState(false)
  const [offlineProgress, setOfflineProgress] = useState(0)

  const kind = doc ? fileKind(doc.mime_type, doc.file_name) : 'other'
  const previewable = canPreview(kind)

  useEffect(() => {
    if (!doc) return
    let alive = true
    let created: string | null = null
    setLoading(true); setError(null); setUrl(null); setText(null)
    setRevisions(null); setViews(null); setUsingOffline(false); setOfflineSaved(false)

    const docKind = fileKind(doc.mime_type, doc.file_name)

    ;(async () => {
      const local = await getOfflineBlob(doc.id)
      if (!alive) return
      setOfflineSaved(!!local)

      let blob = local
      if (local) setUsingOffline(true)

      if (!blob) {
        if (!canPreview(docKind)) { setLoading(false); return }
        try {
          blob = await fetchDocumentBlob(doc.id)
        } catch (e) {
          if (alive) {
            setError(navigator.onLine
              ? await fileErrorDetail(e)
              : 'No network. Save an offline copy of this document to read it here.')
            setLoading(false)
          }
          return
        }
      }

      if (!alive || !blob) return
      if (!canPreview(docKind)) { setLoading(false); return }

      created = URL.createObjectURL(blob)
      setUrl(created)
      if (docKind === 'text') {
        const t = await blob.text()
        if (alive) setText(t)
      }
      if (alive) setLoading(false)
    })()

    return () => {
      alive = false
      if (created) URL.revokeObjectURL(created)
    }
  }, [doc])

  if (!doc) return null

  const download = async () => {
    setBusy(true)
    try {
      const local = await getOfflineBlob(doc.id)
      const blob = local ?? await fetchDocumentBlob(doc.id, true)
      saveBlob(blob, doc.file_name)
    } catch (e) {
      setError(await fileErrorDetail(e))
    } finally {
      setBusy(false)
    }
  }

  const toggleOffline = async () => {
    setOfflineBusy(true); setOfflineProgress(0)
    try {
      if (offlineSaved) {
        await removeOffline(doc.id)
        setOfflineSaved(false)
      } else {
        if (!navigator.onLine) throw new Error('Connect to the network to save an offline copy')
        await saveOfflineCopy(doc, setOfflineProgress)
        setOfflineSaved(true)
      }
      onOfflineChange?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : await fileErrorDetail(e))
    } finally {
      setOfflineBusy(false); setOfflineProgress(0)
    }
  }

  const loadRevisions = async () => {
    if (revisions) return
    try {
      const { data } = await api.get(`/library/documents/${doc.id}/revisions`)
      setRevisions(data)
    } catch (e) {
      setError(await fileErrorDetail(e))
    }
  }

    const loadViews = async () => {
    if (views) return
    try {
      const { data } = await api.get(`/library/documents/${doc.id}/views`, { params: { limit: 30 } })
      setViews(data)
    } catch { setViews([]) }
  }

  return (
    <Dialog
      open={!!doc}
      onClose={onClose}
      fullScreen={mobile}
      fullWidth
      maxWidth="md"
      PaperProps={{ sx: mobile ? undefined : { height: '88vh', maxHeight: '88vh', borderRadius: 3 } }}
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        <AppBar position="static" elevation={0} color="primary">
          <Toolbar variant="dense" sx={{ gap: 0.5 }}>
            <IconButton edge="start" color="inherit" onClick={onClose} aria-label="Close">
              <CloseRoundedIcon />
            </IconButton>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography fontWeight={700} noWrap>{doc.title}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.85 }} noWrap>
                {doc.category} · {KIND_LABEL[kind]} · {formatBytes(doc.size_bytes)} · v{doc.version}
                {usingOffline ? ' · offline copy' : ''}
              </Typography>
            </Box>
            <Tooltip title={offlineSaved ? 'Remove offline copy' : 'Save offline copy'}>
              <span>
                <IconButton color="inherit" onClick={toggleOffline} disabled={offlineBusy}>
                  {offlineBusy
                    ? <CircularProgress size={22} color="inherit" />
                    : offlineSaved ? <OfflinePinRoundedIcon /> : <CloudDownloadRoundedIcon />}
                </IconButton>
              </span>
            </Tooltip>
            {url && (
              <Tooltip title="Open in a new tab">
                <IconButton color="inherit" onClick={() => window.open(url, '_blank', 'noopener')}>
                  <OpenInNewRoundedIcon />
                </IconButton>
              </Tooltip>
            )}
            <Tooltip title="Download">
              <span>
                <IconButton color="inherit" onClick={download} disabled={busy}>
                  <DownloadRoundedIcon />
                </IconButton>
              </span>
            </Tooltip>
          </Toolbar>
          {offlineBusy && offlineProgress > 0 && (
            <LinearProgress variant="determinate" value={offlineProgress} color="secondary" />
          )}
        </AppBar>

        <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}>
          {error && <Alert severity="error" onClose={() => setError(null)} sx={{ m: 2 }}>{error}</Alert>}

          {loading && (
            <Stack flex={1} alignItems="center" justifyContent="center" spacing={2}>
              <CircularProgress />
              <Typography variant="body2" color="text.secondary">Loading document…</Typography>
            </Stack>
          )}

          {!loading && previewable && url && kind === 'pdf' && (
            <Box
              component="iframe" src={url} title={doc.title}
              sx={{ flex: 1, minHeight: 0, width: '100%', border: 0, bgcolor: '#525659' }}
            />
          )}

          {!loading && previewable && url && kind === 'image' && (
            <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 2, textAlign: 'center', ...scrollbar }}>
              <Box component="img" src={url} alt={doc.title} sx={{ maxWidth: '100%', borderRadius: 2, boxShadow: 3 }} />
            </Box>
          )}

          {!loading && previewable && kind === 'text' && (
            <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 2, ...scrollbar }}>
              <Box
                component="pre"
                sx={{
                  m: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  fontFamily: '"SFMono-Regular", Consolas, monospace', fontSize: 13.5, lineHeight: 1.65,
                  bgcolor: 'background.paper', p: 2, borderRadius: 2, border: '1px solid', borderColor: 'divider',
                }}
              >
                {text ?? ''}
              </Box>
            </Box>
          )}

          {!loading && !previewable && (
            <Stack flex={1} alignItems="center" justifyContent="center" spacing={2} sx={{ p: 3, textAlign: 'center' }}>
              <Avatar sx={{ width: 76, height: 76, bgcolor: KIND_COLOR[kind], boxShadow: 3 }}>
                <InsertDriveFileRoundedIcon sx={{ fontSize: 38 }} />
              </Avatar>
              <Typography fontWeight={700}>{KIND_LABEL[kind]} · {formatBytes(doc.size_bytes)}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>
                {kind === 'djvu'
                  ? 'Browsers cannot display DJVU. Download the file and open it in a DJVU reader.'
                  : 'This format has no in-app preview. Download it and open in the matching application.'}
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap justifyContent="center">
                <Button variant="contained" size="large" startIcon={<DownloadRoundedIcon />} onClick={download} disabled={busy}>
                  {busy ? 'Preparing…' : 'Download'}
                </Button>
                <Button
                  variant="outlined" size="large"
                  startIcon={offlineSaved ? <OfflinePinRoundedIcon /> : <CloudDownloadRoundedIcon />}
                  onClick={toggleOffline} disabled={offlineBusy}
                >
                  {offlineSaved ? 'Remove offline copy' : 'Save offline'}
                </Button>
              </Stack>
            </Stack>
          )}

          <Box sx={{ flexShrink: 0, borderTop: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
            <Accordion disableGutters elevation={0} square onChange={(_, open) => { if (open) loadRevisions() }}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Typography fontWeight={700}>Details &amp; version history</Typography>
                  {offlineSaved && <Chip size="small" color="secondary" icon={<OfflinePinRoundedIcon />} label="Offline" />}
                </Stack>
              </AccordionSummary>
              <AccordionDetails sx={{ maxHeight: '34vh', overflow: 'auto', ...scrollbar }}>
                <Stack spacing={1.5}>
                  <Typography variant="body2" color="text.secondary">
                    {doc.description || 'No description.'}
                  </Typography>
                  <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                    {(doc.tags ?? []).map((t) => <Chip key={t} size="small" label={t} />)}
                  </Stack>
                  <Divider />
                  <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                    File: {doc.file_name} · SHA-256: {doc.sha256}
                  </Typography>
                  <Divider />
                  <Typography variant="subtitle2" fontWeight={700}>Versions</Typography>
                  {!revisions && <Typography variant="body2" color="text.secondary">Loading…</Typography>}
                  {(revisions ?? []).map((r) => (
                    <Box key={r.id} sx={{ p: 1.25, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip size="small" color={r.version === doc.version ? 'primary' : 'default'} label={`v${r.version}`} />
                        <Typography variant="body2" fontWeight={600}>{r.file_name}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {formatBytes(r.size_bytes)} · {formatDate(r.uploaded_at)}
                        </Typography>
                      </Stack>
                      {r.note && <Typography variant="caption" color="text.secondary">{r.note}</Typography>}
                    </Box>
                  ))}
                  {isAdmin && (
                    <>
                      <Divider />
                      <Typography variant="subtitle2" fontWeight={700}>Who opened this document</Typography>
                      {!views && (
                        <Button size="small" onClick={loadViews}>Show access log</Button>
                      )}
                      {views && views.length === 0 && (
                        <Typography variant="body2" color="text.secondary">No recorded opens yet.</Typography>
                      )}
                      {(views ?? []).map((v) => (
                        <Stack key={v.id} direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                          <Chip
                            size="small"
                            color={v.kind === 'download' ? 'primary' : 'default'}
                            label={v.kind === 'download' ? 'download' : 'open'}
                          />
                          <Typography variant="body2" fontWeight={600}>{v.user_name ?? 'Unknown user'}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {new Date(v.viewed_at).toLocaleString('en-GB')} · v{v.version}
                          </Typography>
                        </Stack>
                      ))}
                    </>
                  )}
                </Stack>
              </AccordionDetails>
            </Accordion>
          </Box>
        </Box>
      </Box>
    </Dialog>
  )
}