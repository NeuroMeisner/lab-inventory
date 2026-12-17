import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Alert, Avatar, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog,
  DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, LinearProgress,
  MenuItem, Paper, Skeleton, Stack, TextField, Tooltip, Typography, FormControlLabel, Switch,
} from '@mui/material'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import OfflinePinRoundedIcon from '@mui/icons-material/OfflinePinRounded'
import CloudDownloadRoundedIcon from '@mui/icons-material/CloudDownloadRounded'
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded'
import WifiOffRoundedIcon from '@mui/icons-material/WifiOffRounded'
import MenuBookRoundedIcon from '@mui/icons-material/MenuBookRounded'
import PrecisionManufacturingRoundedIcon from '@mui/icons-material/PrecisionManufacturingRounded'
import ScienceRoundedIcon from '@mui/icons-material/ScienceRounded'
import HealthAndSafetyRoundedIcon from '@mui/icons-material/HealthAndSafetyRounded'
import AutoStoriesRoundedIcon from '@mui/icons-material/AutoStoriesRounded'
import FolderRoundedIcon from '@mui/icons-material/FolderRounded'
import PictureAsPdfRoundedIcon from '@mui/icons-material/PictureAsPdfRounded'
import DescriptionRoundedIcon from '@mui/icons-material/DescriptionRounded'
import TableChartRoundedIcon from '@mui/icons-material/TableChartRounded'
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded'
import ImageRoundedIcon from '@mui/icons-material/ImageRounded'
import InsertDriveFileRoundedIcon from '@mui/icons-material/InsertDriveFileRounded'
import { api, errorDetail } from '../api/client'
import type { LibraryCategory, LibraryDocument } from '../api/types'
import { useDebounce } from '../hooks/useDebounce'
import DocumentDialog from '../components/DocumentDialog'
import Snippet from '../components/Snippet'
import {
  KIND_COLOR, KIND_LABEL, type FileKind, fetchDocumentBlob, fileErrorDetail, fileKind,
  formatBytes, formatDate, saveBlob,
} from '../utils/files'
import {
  type OfflineEntry, clearOffline, listOffline, readSnapshot, removeOffline,
  saveOfflineCopy, saveSnapshot,
} from '../utils/libraryOffline'

const LIMIT = 50

const CATEGORY_STYLE: Record<string, { color: string; icon: JSX.Element }> = {
  Methods: { color: '#3949ab', icon: <MenuBookRoundedIcon /> },
  Instruments: { color: '#00838f', icon: <PrecisionManufacturingRoundedIcon /> },
  Protocols: { color: '#6a1b9a', icon: <ScienceRoundedIcon /> },
  Safety: { color: '#c62828', icon: <HealthAndSafetyRoundedIcon /> },
  Books: { color: '#ef6c00', icon: <AutoStoriesRoundedIcon /> },
  Other: { color: '#546e7a', icon: <FolderRoundedIcon /> },
}
const FALLBACK = ['#3949ab', '#00838f', '#6a1b9a', '#c62828', '#ef6c00', '#2e7d32', '#4527a0', '#546e7a']

const scrollbar = {
  '&::-webkit-scrollbar': { width: 10 },
  '&::-webkit-scrollbar-track': { bgcolor: 'rgba(69,39,160,0.07)' },
  '&::-webkit-scrollbar-thumb': {
    bgcolor: 'rgba(69,39,160,0.4)', borderRadius: 8,
    border: '2px solid transparent', backgroundClip: 'content-box',
  },
  scrollbarWidth: 'thin',
} as const

function categoryStyle(name: string) {
  const known = CATEGORY_STYLE[name]
  if (known) return known
  let h = 0
  for (let i = 0; i < name.length; i += 1) h = (h * 31 + name.charCodeAt(i)) >>> 0
  return { color: FALLBACK[h % FALLBACK.length], icon: <FolderRoundedIcon /> }
}

function kindIcon(kind: FileKind) {
  switch (kind) {
    case 'pdf': return <PictureAsPdfRoundedIcon />
    case 'djvu': return <AutoStoriesRoundedIcon />
    case 'docx': return <DescriptionRoundedIcon />
    case 'xlsx': return <TableChartRoundedIcon />
    case 'text': return <ArticleRoundedIcon />
    case 'image': return <ImageRoundedIcon />
    default: return <InsertDriveFileRoundedIcon />
  }
}

export default function LibraryPage() {
  const [categories, setCategories] = useState<LibraryCategory[]>([])
  const [docs, setDocs] = useState<LibraryDocument[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const debounced = useDebounce(query, 300)
  const [category, setCategory] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const [inContent, setInContent] = useState(false)
  const [sort, setSort] = useState<'title' | 'newest' | 'size'>('title')
  const [viewDoc, setViewDoc] = useState<LibraryDocument | null>(null)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)

  const [offline, setOffline] = useState<OfflineEntry[]>([])
  const [offlineOnly, setOfflineOnly] = useState(false)
  const [offlineBusyId, setOfflineBusyId] = useState<number | null>(null)
  const [offlineProgress, setOfflineProgress] = useState(0)
  const [confirmClear, setConfirmClear] = useState(false)
  const [isOnline, setIsOnline] = useState(navigator.onLine)
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null)

  const refreshOffline = useCallback(() => {
    listOffline().then(setOffline).catch(() => setOffline([]))
  }, [])

  useEffect(() => { refreshOffline() }, [refreshOffline])

  useEffect(() => {
    const on = () => setIsOnline(true)
    const off = () => setIsOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const params = useMemo(() => ({
    q: debounced || undefined,
    category: category || undefined,
    tag: tag || undefined,
    in_content: inContent || undefined,
    limit: LIMIT,
  }), [debounced, category, tag, inContent])

  useEffect(() => {
    if (offlineOnly) { setLoading(false); return }
    let alive = true
    setLoading(true); setError(null)
    Promise.all([
      api.get('/library/documents', { params: { ...params, offset: 0 } }),
      api.get('/library/categories'),
    ])
      .then(([d, c]) => {
        if (!alive) return
        setDocs(d.data.items); setTotal(d.data.total)
        setCategories(c.data); setSnapshotAt(null)
        saveSnapshot(c.data, d.data.items)
      })
      .catch(async (e) => {
        const snap = await readSnapshot()
        if (!alive) return
        if (snap) {
          setDocs(snap.documents); setTotal(snap.documents.length)
          setCategories(snap.categories); setSnapshotAt(snap.savedAt)
        } else {
          setError(navigator.onLine ? errorDetail(e) : 'No network yet and no saved library snapshot.')
        }
      })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [params, offlineOnly])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const r = await api.get('/library/documents', { params: { ...params, offset: docs.length } })
      setDocs((prev) => [...prev, ...r.data.items])
      setTotal(r.data.total)
      saveSnapshot(categories, [...docs, ...r.data.items])
    } catch (e) { setError(errorDetail(e)) } finally { setLoadingMore(false) }
  }

  const offlineIds = useMemo(() => new Set(offline.map((o) => o.id)), [offline])
  const offlineBytes = useMemo(() => offline.reduce((s, o) => s + o.size, 0), [offline])

  const visible = useMemo(() => {
    let list = offlineOnly ? offline.map((o) => o.doc) : docs
    if (offlineOnly) {
      const q = debounced.trim().toLowerCase()
      list = list.filter((d) => {
        if (category && d.category !== category) return false
        if (tag && !(d.tags ?? []).includes(tag)) return false
        if (!q) return true
        return [d.title, d.description ?? '', d.file_name, (d.tags ?? []).join(' ')]
          .join(' ').toLowerCase().includes(q)
      })
    }
    const out = [...list]
    if (sort === 'newest') out.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    else if (sort === 'size') out.sort((a, b) => b.size_bytes - a.size_bytes)
    else out.sort((a, b) => a.title.localeCompare(b.title))
    return out
  }, [offlineOnly, offline, docs, debounced, category, tag, sort])

  const quickDownload = async (doc: LibraryDocument) => {
    setDownloadingId(doc.id)
    try {
      const local = offline.find((o) => o.id === doc.id)
      const blob = local ? await (await import('../utils/libraryOffline')).getOfflineBlob(doc.id) : null
      saveBlob(blob ?? await fetchDocumentBlob(doc.id, true), doc.file_name)
    } catch (e) { setError(await fileErrorDetail(e)) } finally { setDownloadingId(null) }
  }

  const toggleOffline = async (doc: LibraryDocument) => {
    setOfflineBusyId(doc.id); setOfflineProgress(0)
    try {
      if (offlineIds.has(doc.id)) {
        await removeOffline(doc.id)
      } else {
        if (!navigator.onLine) throw new Error('Connect to the network to save an offline copy')
        await saveOfflineCopy(doc, setOfflineProgress)
      }
      refreshOffline()
    } catch (e) {
      setError(e instanceof Error ? e.message : await fileErrorDetail(e))
    } finally {
      setOfflineBusyId(null); setOfflineProgress(0)
    }
  }

  const dropOne = async (id: number) => { await removeOffline(id); refreshOffline() }

  const dropAll = async () => { await clearOffline(); refreshOffline(); setConfirmClear(false) }

  const showFolders = !offlineOnly && !category && !tag && !debounced && categories.length > 0
  const totalDocs = categories.reduce((s, c) => s + c.count, 0)
  const shownTotal = offlineOnly ? visible.length : total

  return (
    <Stack spacing={2.5}>
      <Box sx={{
        p: 2.5, borderRadius: 4, color: '#fff', position: 'relative', overflow: 'hidden',
        background: 'linear-gradient(135deg, #1a237e 0%, #4527a0 52%, #00695c 100%)', boxShadow: 4,
      }}>
        <Box sx={{
          position: 'absolute', inset: 0, opacity: 0.16, pointerEvents: 'none',
          background: 'radial-gradient(520px 200px at 88% -30%, #fff 0%, transparent 70%)',
        }} />
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ position: 'relative' }}>
          {(category || offlineOnly) && (
            <IconButton
              onClick={() => { if (offlineOnly) setOfflineOnly(false); else setCategory(null) }}
              sx={{ color: '#fff' }} aria-label="Back"
            >
              <ArrowBackRoundedIcon />
            </IconButton>
          )}
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="h5" fontWeight={800} noWrap>
              {offlineOnly ? 'Saved offline' : category ?? 'Library'}
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.9 }}>
              {offlineOnly
                ? `${offline.length} document${offline.length === 1 ? '' : 's'} · ${formatBytes(offlineBytes)} on this device`
                : category
                  ? `${total} document${total === 1 ? '' : 's'} in this folder`
                  : `${totalDocs} document${totalDocs === 1 ? '' : 's'} · methods, instrument manuals, protocols`}
            </Typography>
          </Box>
        </Stack>
      </Box>

      {!isOnline && (
        <Alert severity="warning" icon={<WifiOffRoundedIcon />}>
          Offline. {snapshotAt
            ? `Showing the saved list from ${formatDate(new Date(snapshotAt).toISOString())}. `
            : ''}
          Only documents marked <b>Offline</b> can be opened.
        </Alert>
      )}

      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
        <Chip
          icon={<OfflinePinRoundedIcon />}
          color={offlineOnly ? 'secondary' : 'default'}
          variant={offlineOnly ? 'filled' : 'outlined'}
          label={`Offline: ${offline.length} · ${formatBytes(offlineBytes)}`}
          onClick={() => setOfflineOnly((v) => !v)}
        />
        {offline.length > 0 && (
          <Button size="small" color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={() => setConfirmClear(true)}>
            Clear all
          </Button>
        )}
      </Stack>

      <TextField
        fullWidth placeholder="Search title, description, tag or file name"
        value={query} onChange={(e) => setQuery(e.target.value)}
        InputProps={{
          startAdornment: <InputAdornment position="start"><SearchRoundedIcon /></InputAdornment>,
          endAdornment: query ? (
            <InputAdornment position="end">
              <IconButton size="small" onClick={() => setQuery('')} aria-label="Clear search">
                <CloseRoundedIcon fontSize="small" />
              </IconButton>
            </InputAdornment>
          ) : null,
        }}
      />

      <FormControlLabel
        control={<Switch checked={inContent} onChange={(e) => setInContent(e.target.checked)} />}
        label={
          <Typography variant="body2">
            Search inside documents <Typography component="span" variant="caption" color="text.secondary">
              (PDF, DOCX, XLSX, MD — indexed text)
            </Typography>
          </Typography>
        }
      />

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      {showFolders && (
        <Box sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: 'repeat(4, minmax(0, 1fr))' },
          gap: 2,
        }}>
          {categories.map((c) => {
            const st = categoryStyle(c.category)
            return (
              <Paper
                key={c.category} onClick={() => setCategory(c.category)} elevation={0}
                sx={{
                  p: 2, borderRadius: 4, textAlign: 'center', cursor: 'pointer',
                  border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper',
                  transition: 'transform 0.12s ease, box-shadow 0.12s ease',
                  '&:hover': { transform: 'translateY(-3px)', boxShadow: 5 },
                  '&:active': { transform: 'scale(0.97)' },
                }}
              >
                <Avatar sx={{ bgcolor: st.color, width: 58, height: 58, mx: 'auto', mb: 1, boxShadow: 2 }}>
                  {st.icon}
                </Avatar>
                <Typography fontWeight={700} fontSize={15} noWrap>{c.category}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {c.count} document{c.count === 1 ? '' : 's'}
                </Typography>
              </Paper>
            )
          })}
        </Box>
      )}

      {(tag || category || debounced || offlineOnly) && (
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          {category && <Chip label={`Folder: ${category}`} onDelete={() => setCategory(null)} color="primary" />}
          {tag && <Chip label={`Tag: ${tag}`} onDelete={() => setTag(null)} color="secondary" />}
          {debounced && <Chip label={`“${debounced}”`} onDelete={() => setQuery('')} />}
          <Box sx={{ flex: 1 }} />
          <TextField
            select size="small" label="Sort" value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)} sx={{ minWidth: 150 }}
          >
            <MenuItem value="title">Title A–Z</MenuItem>
            <MenuItem value="newest">Recently updated</MenuItem>
            <MenuItem value="size">Largest first</MenuItem>
          </TextField>
        </Stack>
      )}

      {loading && (
        <Stack spacing={1.5}>
          {[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={112} sx={{ borderRadius: 3 }} />)}
        </Stack>
      )}

      {!loading && visible.length === 0 && (
        <Alert severity="info">
          {offlineOnly
            ? 'No offline copies yet. Tap the cloud icon on a document to save it for offline use.'
            : totalDocs === 0
              ? 'The library is empty. An administrator can upload documents in Library admin.'
              : 'Nothing matches the current filters.'}
        </Alert>
      )}

      {!loading && visible.length > 0 && (
        <Stack spacing={1.5}>
          {!showFolders && (
            <Typography variant="body2" color="text.secondary">
              Showing {visible.length} of {shownTotal}
            </Typography>
          )}
          {visible.map((doc) => {
            const kind = fileKind(doc.mime_type, doc.file_name)
            const saved = offlineIds.has(doc.id)
            const canOpen = isOnline || saved
            return (
              <Card key={doc.id} variant="outlined" sx={{
                borderRadius: 3, transition: 'box-shadow .12s', '&:hover': { boxShadow: 4 },
                borderColor: saved ? 'secondary.main' : 'divider',
              }}>
                <CardContent>
                  <Stack direction="row" spacing={1.5} alignItems="flex-start">
                    <Avatar variant="rounded" sx={{ bgcolor: KIND_COLOR[kind], width: 46, height: 46, flexShrink: 0 }}>
                      {kindIcon(kind)}
                    </Avatar>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography fontWeight={700} sx={{ wordBreak: 'break-word' }}>{doc.title}</Typography>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                        <Chip size="small" label={KIND_LABEL[kind]} sx={{ bgcolor: KIND_COLOR[kind], color: '#fff', fontWeight: 700 }} />
                        <Chip size="small" variant="outlined" label={doc.category} onClick={() => setCategory(doc.category)} />
                        {saved && <Chip size="small" color="secondary" icon={<OfflinePinRoundedIcon />} label="Offline" />}
                        {doc.content_match && <Chip size="small" color="secondary" variant="outlined" label="text match" />}
                        <Typography variant="caption" color="text.secondary">
                          {formatBytes(doc.size_bytes)} · v{doc.version} · {formatDate(doc.updated_at)}
                        </Typography>
                      </Stack>
                      {doc.description && (
                        <Typography variant="body2" color="text.secondary" sx={{
                          mt: 0.75, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}>
                          {doc.description}
                        </Typography>
                      )}
                      {doc.snippet && <Snippet text={doc.snippet} />}
                      {(doc.tags ?? []).length > 0 && (
                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.75 }}>
                          {(doc.tags ?? []).map((t) => (
                            <Chip key={t} size="small" label={t} onClick={() => setTag(t)} variant={tag === t ? 'filled' : 'outlined'} />
                          ))}
                        </Stack>
                      )}
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1.25 }}>
                        <Tooltip title={canOpen ? '' : 'Save an offline copy to open without network'}>
                          <span>
                            <Button variant="contained" onClick={() => setViewDoc(doc)} disabled={!canOpen}>Open</Button>
                          </span>
                        </Tooltip>
                        <Tooltip title={saved ? 'Remove offline copy' : 'Save offline copy'}>
                          <span>
                            <IconButton
                              color={saved ? 'secondary' : 'default'}
                              onClick={() => toggleOffline(doc)}
                              disabled={offlineBusyId === doc.id}
                            >
                              {offlineBusyId === doc.id
                                ? <CircularProgress size={22} />
                                : saved ? <OfflinePinRoundedIcon /> : <CloudDownloadRoundedIcon />}
                            </IconButton>
                          </span>
                        </Tooltip>
                        <Tooltip title="Download">
                          <span>
                            <IconButton onClick={() => quickDownload(doc)} disabled={downloadingId === doc.id}>
                              {downloadingId === doc.id ? <CircularProgress size={22} /> : <DownloadRoundedIcon />}
                            </IconButton>
                          </span>
                        </Tooltip>
                        {offlineOnly && (
                          <Button size="small" color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={() => dropOne(doc.id)}>
                            Remove
                          </Button>
                        )}
                      </Stack>
                      {offlineBusyId === doc.id && offlineProgress > 0 && (
                        <Box sx={{ mt: 1 }}>
                          <LinearProgress variant="determinate" value={offlineProgress} color="secondary" sx={{ height: 6, borderRadius: 3 }} />
                          <Typography variant="caption" color="text.secondary">{offlineProgress}%</Typography>
                        </Box>
                      )}
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            )
          })}
          {!offlineOnly && docs.length < total && (
            <Button variant="outlined" size="large" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : `Load more (${total - docs.length})`}
            </Button>
          )}
        </Stack>
      )}

      {offlineOnly && offline.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
          <Typography fontWeight={700} sx={{ mb: 1 }}>Device storage</Typography>
          <Stack spacing={0.75} sx={{ maxHeight: 220, overflow: 'auto', ...scrollbar }}>
            {offline.map((o) => (
              <Stack key={o.id} direction="row" spacing={1} alignItems="center">
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>{o.doc.title}</Typography>
                <Typography variant="caption" color="text.secondary">{formatBytes(o.size)}</Typography>
                <IconButton size="small" onClick={() => dropOne(o.id)} aria-label="Remove offline copy">
                  <DeleteOutlineRoundedIcon fontSize="small" />
                </IconButton>
              </Stack>
            ))}
          </Stack>
        </Paper>
      )}

      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} fullWidth maxWidth="xs">
        <DialogTitle>Remove all offline copies?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {offline.length} document{offline.length === 1 ? '' : 's'} ({formatBytes(offlineBytes)}) will be removed
            from this device. Files stay on the server and can be saved again at any time.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmClear(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={dropAll}>Remove all</Button>
        </DialogActions>
      </Dialog>

      <DocumentDialog doc={viewDoc} onClose={() => setViewDoc(null)} onOfflineChange={refreshOffline} />
    </Stack>
  )
}