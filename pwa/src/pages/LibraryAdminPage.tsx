import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert, Autocomplete, Avatar, Box, Button, Card, CardContent, Checkbox, Chip,
  CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, IconButton, InputAdornment, LinearProgress, MenuItem, Paper,
  Snackbar, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material'
import CloudUploadRoundedIcon from '@mui/icons-material/CloudUploadRounded'
import UploadFileRoundedIcon from '@mui/icons-material/UploadFileRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import DeleteRoundedIcon from '@mui/icons-material/DeleteRounded'
import EditRoundedIcon from '@mui/icons-material/EditRounded'
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded'
import ArchiveRoundedIcon from '@mui/icons-material/ArchiveRounded'
import UnarchiveRoundedIcon from '@mui/icons-material/UnarchiveRounded'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded'
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded'
import BookmarkRoundedIcon from '@mui/icons-material/BookmarkRounded'
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded'
import FolderRoundedIcon from '@mui/icons-material/FolderRounded'
import DriveFileMoveRoundedIcon from '@mui/icons-material/DriveFileMoveRounded'
import PictureAsPdfRoundedIcon from '@mui/icons-material/PictureAsPdfRounded'
import AutoStoriesRoundedIcon from '@mui/icons-material/AutoStoriesRounded'
import DescriptionRoundedIcon from '@mui/icons-material/DescriptionRounded'
import TableChartRoundedIcon from '@mui/icons-material/TableChartRounded'
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded'
import ImageRoundedIcon from '@mui/icons-material/ImageRounded'
import InsertDriveFileRoundedIcon from '@mui/icons-material/InsertDriveFileRounded'
import FolderOpenRoundedIcon from '@mui/icons-material/FolderOpenRounded'

import type { InboxPreview, InboxPurgeResult, ImportResult, LibraryCategory, 
  LibraryDocument, LibraryReindexResult, LibraryStorageInfo 
} from '../api/types'

import { useNavigate } from 'react-router-dom'
import { api, errorDetail } from '../api/client'
import { useAuthStore } from '../store/auth'
import { useDebounce } from '../hooks/useDebounce'
import DocumentDialog from '../components/DocumentDialog'
import LibraryActivity from '../components/LibraryActivity'
import { successFeedback } from '../utils/sound'
import {
  KIND_COLOR, KIND_LABEL, type FileKind, fetchDocumentBlob, fileErrorDetail, fileKind,
  formatBytes, formatDate, saveBlob,
} from '../utils/files'

const LIMIT = 50
const MAX_MB = 50
const MAX_DJVU_MB = 300
const ALLOWED_EXT = ['pdf', 'djvu', 'djv', 'docx', 'xlsx', 'md', 'txt', 'png', 'jpg', 'jpeg']
const STARTER_FOLDERS = ['Methods', 'Instruments', 'Protocols', 'Safety', 'Books', 'Other']
const VIEWS_KEY = 'lab-library-views'

const scrollbar = {
  '&::-webkit-scrollbar': { width: 10, height: 10 },
  '&::-webkit-scrollbar-track': { bgcolor: 'rgba(69,39,160,0.07)' },
  '&::-webkit-scrollbar-thumb': {
    bgcolor: 'rgba(69,39,160,0.42)', borderRadius: 8,
    border: '2px solid transparent', backgroundClip: 'content-box',
  },
  '&::-webkit-scrollbar-thumb:hover': { bgcolor: 'rgba(69,39,160,0.68)' },
  scrollbarWidth: 'thin',
  scrollbarColor: 'rgba(69,39,160,0.42) rgba(69,39,160,0.07)',
} as const

type UploadStatus = 'ready' | 'uploading' | 'done' | 'error' | 'canceled'

interface UploadItem {
  id: string
  file: File
  title: string
  category: string
  tags: string
  description: string
  status: UploadStatus
  progress: number
  loaded: number
  error?: string
  docId?: number
}

interface SavedView {
  name: string
  query: string
  category: string | null
  archived: boolean
  sort: 'title' | 'newest' | 'size'
}

interface LastAction { ids: number[]; type: 'archive' | 'restore' }

const extOf = (name: string) => name.toLowerCase().split('.').pop() ?? ''
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`

function titleFromFileName(name: string) {
  return name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function validateFile(file: File): string | null {
  const ext = extOf(file.name)
  if (!ALLOWED_EXT.includes(ext)) return `Unsupported type “.${ext || '?'}”`
  if (file.size === 0) return 'File is empty'
  const limit = (ext === 'djvu' || ext === 'djv' ? MAX_DJVU_MB : MAX_MB) * 1024 * 1024
  if (file.size > limit) return `Exceeds ${ext === 'djvu' || ext === 'djv' ? MAX_DJVU_MB : MAX_MB} MB limit`
  return null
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

function readViews(): SavedView[] {
  try {
    const raw = localStorage.getItem(VIEWS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

export default function LibraryAdminPage() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const isAdmin = user?.role === 'admin'

  const [categories, setCategories] = useState<LibraryCategory[]>([])
  const [docs, setDocs] = useState<LibraryDocument[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [lastAction, setLastAction] = useState<LastAction | null>(null)

  const [query, setQuery] = useState('')
  const debounced = useDebounce(query, 300)
  const [filterCategory, setFilterCategory] = useState<string | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [sort, setSort] = useState<'title' | 'newest' | 'size'>('newest')
  const [views, setViews] = useState<SavedView[]>(readViews)
  const [viewDialog, setViewDialog] = useState(false)
  const [viewName, setViewName] = useState('')

  const [queue, setQueue] = useState<UploadItem[]>([])
  const [dragActive, setDragActive] = useState(false)
  const [defaultCategory, setDefaultCategory] = useState('')
  const [busy, setBusy] = useState(false)
  const controllers = useRef(new Map<string, AbortController>())
  const inputRef = useRef<HTMLInputElement | null>(null)

  const [selected, setSelected] = useState<number[]>([])
  const [moveTarget, setMoveTarget] = useState('')
  const [viewDoc, setViewDoc] = useState<LibraryDocument | null>(null)
  const [downloadingId, setDownloadingId] = useState<number | null>(null)

  const [editDoc, setEditDoc] = useState<LibraryDocument | null>(null)
  const [editForm, setEditForm] = useState({ title: '', category: '', tags: '', description: '' })
  const [versionDoc, setVersionDoc] = useState<LibraryDocument | null>(null)
  const [versionFile, setVersionFile] = useState<File | null>(null)
  const [versionNote, setVersionNote] = useState('')
  const [versionProgress, setVersionProgress] = useState(0)
  const [versionBusy, setVersionBusy] = useState(false)
  const [archiveDoc, setArchiveDoc] = useState<LibraryDocument | null>(null)
  const [reindexing, setReindexing] = useState(false)
  const [reindexResult, setReindexResult] = useState<LibraryReindexResult | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importPreview, setImportPreview] = useState<InboxPreview | null>(null)
  const [importLoading, setImportLoading] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [purgeConfirm, setPurgeConfirm] = useState(false)
  const [purgeBusy, setPurgeBusy] = useState(false)
  const [purgeResult, setPurgeResult] = useState<InboxPurgeResult | null>(null)

  const [storageInfo, setStorageInfo] = useState<LibraryStorageInfo | null>(null)
  const [storageBusy, setStorageBusy] = useState(false)

  const checkStorage = async () => {
    setStorageBusy(true); setError(null)
    try {
      const { data } = await api.get('/library/storage-info')
      setStorageInfo(data)
    } catch (e) { setError(errorDetail(e)) } finally { setStorageBusy(false) }
  }

  const leftoverFiles = useMemo(
    () => (importPreview?.files ?? []).filter((f) => f.status !== 'ready'),
    [importPreview],
  )
  const leftoverBytes = useMemo(
    () => leftoverFiles.reduce((s, f) => s + f.size_bytes, 0),
    [leftoverFiles],
  )

  const runReindex = async (force = false) => {
    setReindexing(true); setError(null)
    try {
      const { data } = await api.post('/library/reindex', null, { params: { force, limit: 500 } })
      setReindexResult(data)
      setNotice(`Indexed ${data.extracted} of ${data.processed} documents`)
    } catch (e) { setError(errorDetail(e)) } finally { setReindexing(false) }
  }

  const rescanInbox = async () => {
    const { data } = await api.get('/library/import/preview')
    setImportPreview(data)
  }

  const openImport = async () => {
    setImportOpen(true); setImportResult(null); setPurgeResult(null)
    setImportLoading(true); setError(null)
    try { await rescanInbox() }
    catch (e) { setError(errorDetail(e)); setImportOpen(false) }
    finally { setImportLoading(false) }
  }

  const runImport = async () => {
    setImportBusy(true); setError(null)
    try {
      const { data } = await api.post('/library/import')
      setImportResult(data)
      setNotice(`Import: ${data.created} added, ${data.skipped} skipped, ${data.failed} failed`)
      loadCategories(); await reload()
      try { await rescanInbox() } catch { /* список обновится кнопкой Rescan */ }
    } catch (e) { setError(errorDetail(e)) }
    finally { setImportBusy(false) }
  }

  const runPurge = async () => {
    setPurgeBusy(true); setError(null)
    try {
      const { data } = await api.post('/library/import/purge', {
        statuses: ['unsupported', 'too_large', 'duplicate'],
      })
      setPurgeResult(data)
      setNotice(`Removed ${data.deleted} file${data.deleted === 1 ? '' : 's'} · ${formatBytes(data.freed_bytes)} freed`)
      setPurgeConfirm(false)
      try { await rescanInbox() } catch { /* список обновится кнопкой Rescan */ }
    } catch (e) { setError(errorDetail(e)) }
    finally { setPurgeBusy(false) }
  }

  const closeImport = () => {
    if (importBusy || purgeBusy) return
    setImportOpen(false); setImportPreview(null)
    setImportResult(null); setPurgeResult(null)
  }

  const folderOptions = useMemo(
    () => Array.from(new Set([...STARTER_FOLDERS, ...categories.map((c) => c.category)])).sort(),
    [categories],
  )

  const loadCategories = useCallback(() => {
    api.get('/library/categories').then((r) => setCategories(r.data)).catch(() => {})
  }, [])

  const params = useMemo(() => ({
    q: debounced || undefined,
    category: filterCategory || undefined,
    include_archived: showArchived || undefined,
    limit: LIMIT,
  }), [debounced, filterCategory, showArchived])

  const reload = useCallback(() => {
    setLoading(true); setError(null)
    return api.get('/library/documents', { params: { ...params, offset: 0 } })
      .then((r) => { setDocs(r.data.items); setTotal(r.data.total) })
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [params])

  useEffect(() => { if (isAdmin) { loadCategories(); reload() } }, [isAdmin, loadCategories, reload])
  useEffect(() => { setSelected([]) }, [debounced, filterCategory, showArchived])

  const loadMore = async () => {
    setLoadingMore(true)
    try {
      const r = await api.get('/library/documents', { params: { ...params, offset: docs.length } })
      setDocs((prev) => [...prev, ...r.data.items])
      setTotal(r.data.total)
    } catch (e) { setError(errorDetail(e)) } finally { setLoadingMore(false) }
  }

  const sorted = useMemo(() => {
    const list = [...docs]
    if (sort === 'newest') list.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
    else if (sort === 'size') list.sort((a, b) => b.size_bytes - a.size_bytes)
    else list.sort((a, b) => a.title.localeCompare(b.title))
    return list
  }, [docs, sort])

  /* ---------------- upload queue ---------------- */

  const patch = useCallback((id: string, next: Partial<UploadItem>) => {
    setQueue((q) => q.map((i) => (i.id === id ? { ...i, ...next } : i)))
  }, [])

  const addFiles = (files: FileList | File[]) => {
    const incoming: UploadItem[] = Array.from(files).map((file) => {
      const problem = validateFile(file)
      return {
        id: uid(), file,
        title: titleFromFileName(file.name),
        category: defaultCategory,
        tags: '', description: '',
        status: problem ? 'error' : 'ready',
        progress: 0, loaded: 0,
        error: problem ?? undefined,
      }
    })
    setQueue((q) => [...q, ...incoming])
  }

  const uploadOne = async (item: UploadItem) => {
    const problem = validateFile(item.file)
    if (problem) { patch(item.id, { status: 'error', error: problem }); return }
    if (!item.category.trim()) { patch(item.id, { status: 'error', error: 'Choose a folder' }); return }

    const controller = new AbortController()
    controllers.current.set(item.id, controller)
    patch(item.id, { status: 'uploading', progress: 0, loaded: 0, error: undefined })

    const fd = new FormData()
    fd.append('file', item.file)
    fd.append('title', item.title.trim() || item.file.name)
    fd.append('category', item.category.trim())
    if (item.description.trim()) fd.append('description', item.description.trim())
    if (item.tags.trim()) fd.append('tags', item.tags.trim())

    try {
      const { data } = await api.post('/library/documents', fd, {
        signal: controller.signal,
        onUploadProgress: (e) => {
          const size = e.total ?? item.file.size
          patch(item.id, {
            loaded: e.loaded,
            progress: size ? Math.min(99, Math.round((e.loaded / size) * 100)) : 0,
          })
        },
      })
      patch(item.id, { status: 'done', progress: 100, loaded: item.file.size, docId: data.id })
      successFeedback()
    } catch (e) {
      if (controller.signal.aborted) patch(item.id, { status: 'canceled', error: 'Canceled' })
      else patch(item.id, { status: 'error', error: await fileErrorDetail(e) })
    } finally {
      controllers.current.delete(item.id)
    }
  }

  const uploadAll = async () => {
    if (busy) return
    setBusy(true)
    const pending = queue.filter((i) => i.status === 'ready' || i.status === 'error' || i.status === 'canceled')
    for (const item of pending) {
      // eslint-disable-next-line no-await-in-loop
      await uploadOne(item)
    }
    setBusy(false)
    loadCategories()
    await reload()
    setNotice('Upload finished')
  }

  const cancelAll = () => { controllers.current.forEach((c) => c.abort()) }
  const cancelOne = (id: string) => { controllers.current.get(id)?.abort() }
  const removeItem = (id: string) => { cancelOne(id); setQueue((q) => q.filter((i) => i.id !== id)) }
  const clearFinished = () => setQueue((q) => q.filter((i) => i.status !== 'done'))
  const applyFolderToAll = () => {
    if (!defaultCategory.trim()) return
    setQueue((q) => q.map((i) => (i.status === 'done' ? i : { ...i, category: defaultCategory.trim() })))
  }

  const pendingCount = queue.filter((i) => i.status !== 'done').length
  const missingFolder = queue.some((i) => i.status !== 'done' && !i.category.trim())

  /* ---------------- mutations ---------------- */

  const quickDownload = async (doc: LibraryDocument) => {
    setDownloadingId(doc.id)
    try { saveBlob(await fetchDocumentBlob(doc.id, true), doc.file_name) }
    catch (e) { setError(await fileErrorDetail(e)) }
    finally { setDownloadingId(null) }
  }

  const submitEdit = async () => {
    if (!editDoc) return
    const before = docs
    const payload = {
      title: editForm.title.trim(),
      category: editForm.category.trim(),
      tags: editForm.tags.split(',').map((t) => t.trim()).filter(Boolean),
      description: editForm.description.trim() || null,
    }
    setDocs((d) => d.map((x) => (x.id === editDoc.id ? { ...x, ...payload } : x)))
    setEditDoc(null)
    try {
      await api.put(`/library/documents/${editDoc.id}`, payload)
      setNotice('Document updated'); loadCategories(); reload()
    } catch (e) { setDocs(before); setError(errorDetail(e)) }
  }

  const submitVersion = async () => {
    if (!versionDoc || !versionFile) return
    const problem = validateFile(versionFile)
    if (problem) { setError(problem); return }
    const controller = new AbortController()
    controllers.current.set('version', controller)
    setVersionBusy(true); setVersionProgress(0)
    const fd = new FormData()
    fd.append('file', versionFile)
    if (versionNote.trim()) fd.append('note', versionNote.trim())
    try {
      await api.post(`/library/documents/${versionDoc.id}/revision`, fd, {
        signal: controller.signal,
        onUploadProgress: (e) => {
          const size = e.total ?? versionFile.size
          setVersionProgress(size ? Math.min(99, Math.round((e.loaded / size) * 100)) : 0)
        },
      })
      setVersionProgress(100)
      successFeedback()
      setNotice(`Version uploaded for “${versionDoc.title}”`)
      setVersionDoc(null); setVersionFile(null); setVersionNote('')
      reload()
    } catch (e) {
      if (!controller.signal.aborted) setError(await fileErrorDetail(e))
    } finally {
      controllers.current.delete('version')
      setVersionBusy(false)
    }
  }

  const runBatch = async (ids: number[], type: 'archive' | 'restore') => {
    const before = docs
    setDocs((d) => (type === 'archive' && !showArchived
      ? d.filter((x) => !ids.includes(x.id))
      : d.map((x) => (ids.includes(x.id) ? { ...x, is_archived: type === 'archive' } : x))))
    setSelected([])
    try {
      await Promise.all(ids.map((id) => (type === 'archive'
        ? api.delete(`/library/documents/${id}`)
        : api.post(`/library/documents/${id}/restore`))))
      setLastAction({ ids, type })
      setNotice(type === 'archive'
        ? `${ids.length} document${ids.length === 1 ? '' : 's'} archived`
        : `${ids.length} document${ids.length === 1 ? '' : 's'} restored`)
      loadCategories(); reload()
    } catch (e) { setDocs(before); setError(errorDetail(e)) }
  }

  const undoLast = async () => {
    if (!lastAction) return
    const inverse = lastAction.type === 'archive' ? 'restore' : 'archive'
    const ids = lastAction.ids
    setLastAction(null); setNotice(null)
    await runBatch(ids, inverse)
    setLastAction(null)
    setNotice('Action undone')
  }

  const bulkMove = async () => {
    if (!moveTarget.trim() || selected.length === 0) return
    const before = docs
    const target = moveTarget.trim()
    setDocs((d) => d.map((x) => (selected.includes(x.id) ? { ...x, category: target } : x)))
    const ids = [...selected]
    setSelected([]); setMoveTarget('')
    try {
      await Promise.all(ids.map((id) => api.put(`/library/documents/${id}`, { category: target })))
      setNotice(`${ids.length} moved to “${target}”`); loadCategories(); reload()
    } catch (e) { setDocs(before); setError(errorDetail(e)) }
  }

  const saveView = () => {
    const name = viewName.trim()
    if (!name) return
    const next = [...views.filter((v) => v.name !== name),
      { name, query, category: filterCategory, archived: showArchived, sort }]
    setViews(next)
    localStorage.setItem(VIEWS_KEY, JSON.stringify(next))
    setViewDialog(false); setViewName(''); setNotice(`View “${name}” saved`)
  }

  const applyView = (v: SavedView) => {
    setQuery(v.query); setFilterCategory(v.category); setShowArchived(v.archived); setSort(v.sort)
  }

  const dropView = (name: string) => {
    const next = views.filter((v) => v.name !== name)
    setViews(next); localStorage.setItem(VIEWS_KEY, JSON.stringify(next))
  }

  const toggleSelect = (id: number) => {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  const allVisibleSelected = sorted.length > 0 && sorted.every((d) => selected.includes(d.id))

  if (!isAdmin) {
    return (
      <Stack spacing={2}>
        <Alert severity="warning">Administrator access is required to manage the library.</Alert>
        <Button variant="contained" onClick={() => navigate('/library')}>Go to Library</Button>
      </Stack>
    )
  }

  const totalDocs = categories.reduce((s, c) => s + c.count, 0)

  return (
    <Stack spacing={2.5}>
      <Box sx={{
        p: 2.5, borderRadius: 4, color: '#fff', position: 'relative', overflow: 'hidden', boxShadow: 4,
        background: 'linear-gradient(135deg, #1a237e 0%, #4527a0 48%, #ad1457 100%)',
      }}>
        <Box sx={{
          position: 'absolute', inset: 0, opacity: 0.18, pointerEvents: 'none',
          background: 'radial-gradient(560px 220px at 92% -40%, #ffd54f 0%, transparent 70%)',
        }} />
        <Stack direction="row" alignItems="center" spacing={1.5} sx={{ position: 'relative' }} flexWrap="wrap" useFlexGap>
          <Avatar sx={{ bgcolor: 'rgba(255,255,255,0.18)', width: 52, height: 52 }}>
            <CloudUploadRoundedIcon />
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 180 }}>
            <Typography variant="h5" fontWeight={800}>Library admin</Typography>
            <Typography variant="body2" sx={{ opacity: 0.9 }}>
              Upload methods, instrument manuals and protocols · PDF, DJVU, DOCX, XLSX, MD, images
            </Typography>
          </Box>
          <Stack direction="row" spacing={1}>
            <Chip label={`${categories.length} folders`} sx={{ bgcolor: 'rgba(255,255,255,0.2)', color: '#fff', fontWeight: 700 }} />
            <Chip label={`${totalDocs} documents`} sx={{ bgcolor: 'rgba(255,255,255,0.2)', color: '#fff', fontWeight: 700 }} />
          </Stack>
        </Stack>
      </Box>

      <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 3 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Button variant="contained" startIcon={<FolderOpenRoundedIcon />} onClick={openImport}>
            Import from inbox
          </Button>
          <Divider orientation="vertical" flexItem />
          <Button variant="outlined" onClick={() => runReindex(false)} disabled={reindexing}>
            {reindexing ? 'Indexing…' : 'Index text for search'}
          </Button>
          <Button size="small" onClick={() => runReindex(true)} disabled={reindexing}>Re-index all</Button>
          <Button size="small" onClick={checkStorage} disabled={storageBusy}>
            {storageBusy ? 'Checking…' : 'Storage check'}
          </Button>          
          {reindexing && <CircularProgress size={22} />}
          {reindexResult && (
            <Typography variant="body2" color="text.secondary">
              {reindexResult.extracted} indexed · {reindexResult.skipped} without text · {reindexResult.remaining} pending
            </Typography>
          )}
          {storageInfo && (
            <Box sx={{ width: '100%', mt: 1 }}>
              {!storageInfo.library_mounted && (
                <Alert severity="error" sx={{ mb: 1 }}>
                  <b>Storage is not a mounted volume.</b> Files written now stay inside the container and
                  will be destroyed on rebuild. Fix the bind mount in docker-compose, then restart.
                  {storageInfo.require_mount && ' Writing is currently blocked to protect your data.'}
                </Alert>
              )}
              {storageInfo.library_mounted && !storageInfo.library_writable && (
                <Alert severity="error" sx={{ mb: 1 }}>Storage is mounted but not writable by the backend.</Alert>
              )}
              {!storageInfo.inbox_mount.mounted && (
                <Alert severity="warning" sx={{ mb: 1 }}>
                  Inbox is not a mounted volume — files uploaded over SFTP will not be visible to the backend.
                </Alert>
              )}
              {storageInfo.library_mount.host_path && storageInfo.inbox_mount.host_path
                && storageInfo.library_mount.host_path === storageInfo.inbox_mount.host_path && (
                <Alert severity="error" sx={{ mb: 1 }}>
                  Storage and inbox point to the <b>same server folder</b>. Import would delete your stored
                  files. Give them separate folders in docker-compose.
                </Alert>
              )}
              <Stack spacing={0.4}>
                <Typography variant="body2">
                  <b>Storage:</b> {storageInfo.file_count} file{storageInfo.file_count === 1 ? '' : 's'} · {formatBytes(storageInfo.total_bytes)}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                  on server: {storageInfo.library_mount.host_path ?? `${storageInfo.library_host_path} (declared, NOT mounted)`}
                  {' '}· in container: {storageInfo.library_dir}
                  {storageInfo.library_mount.source ? ` · ${storageInfo.library_mount.fs_type} @ ${storageInfo.library_mount.source}` : ''}
                </Typography>
                <Typography variant="body2">
                  <b>Inbox:</b> {storageInfo.inbox_file_count} file{storageInfo.inbox_file_count === 1 ? '' : 's'}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                  on server: {storageInfo.inbox_mount.host_path ?? `${storageInfo.inbox_host_path} (declared, NOT mounted)`}
                  {' '}· in container: {storageInfo.inbox_dir}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Names on disk are SHA-256 hashes; original names live in the database.
                </Typography>
              </Stack>
            </Box>
          )}       
        </Stack>
      </Paper>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}

      {/* ---------- drop zone ---------- */}
      <Paper
        variant="outlined"
        onDragOver={(e) => { e.preventDefault(); setDragActive(true) }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => { e.preventDefault(); setDragActive(false); if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files) }}
        sx={{
          p: 2.5, borderRadius: 4, borderStyle: 'dashed', borderWidth: 2,
          borderColor: dragActive ? 'secondary.main' : 'divider',
          bgcolor: dragActive ? 'rgba(173,20,87,0.06)' : 'background.paper',
          transition: 'border-color .15s, background-color .15s, transform .15s',
          transform: dragActive ? 'scale(1.01)' : 'none',
        }}
      >
        <Stack spacing={2}>
          <Stack direction="row" spacing={2} alignItems="center" flexWrap="wrap" useFlexGap>
            <Avatar sx={{ bgcolor: '#4527a0', width: 48, height: 48 }}>
              <UploadFileRoundedIcon />
            </Avatar>
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography fontWeight={700}>Drop files here</Typography>
              <Typography variant="body2" color="text.secondary">
                Up to {MAX_MB} MB per file · DJVU up to {MAX_DJVU_MB} MB
              </Typography>
            </Box>
            <Button variant="contained" startIcon={<UploadFileRoundedIcon />} onClick={() => inputRef.current?.click()}>
              Choose files
            </Button>
            <input
              ref={inputRef} type="file" multiple hidden
              accept={ALLOWED_EXT.map((e) => `.${e}`).join(',')}
              onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = '' }}
            />
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Autocomplete
              freeSolo sx={{ minWidth: 240, flex: 1 }}
              options={folderOptions}
              inputValue={defaultCategory}
              onInputChange={(_, v) => setDefaultCategory(v)}
              renderInput={(p) => <TextField {...p} size="small" label="Folder for new files" placeholder="Protocols" />}
            />
            <Button variant="outlined" onClick={applyFolderToAll} disabled={!defaultCategory.trim() || queue.length === 0}>
              Apply to all
            </Button>
          </Stack>

          {queue.length > 0 && (
            <>
              <Divider />
              <Stack spacing={1.25} sx={{ maxHeight: 360, overflow: 'auto', pr: 0.5, ...scrollbar }}>
                {queue.map((item) => {
                  const kind = fileKind('', item.file.name)
                  return (
                    <Box key={item.id} sx={{
                      p: 1.5, borderRadius: 2.5, border: '1px solid', borderColor: 'divider',
                      bgcolor: item.status === 'error' ? 'rgba(198,40,40,0.05)' : 'background.default',
                    }}>
                      <Stack direction="row" spacing={1.25} alignItems="flex-start">
                        <Avatar variant="rounded" sx={{ bgcolor: KIND_COLOR[kind], width: 38, height: 38, flexShrink: 0 }}>
                          {kindIcon(kind)}
                        </Avatar>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                            <Typography variant="body2" fontWeight={700} noWrap sx={{ maxWidth: 260 }}>
                              {item.file.name}
                            </Typography>
                            <Chip size="small" label={formatBytes(item.file.size)} />
                            {item.status === 'done' && <Chip size="small" color="success" icon={<CheckCircleRoundedIcon />} label="Uploaded" />}
                            {item.status === 'error' && <Chip size="small" color="error" icon={<ErrorRoundedIcon />} label={item.error ?? 'Failed'} />}
                            {item.status === 'canceled' && <Chip size="small" label="Canceled" />}
                          </Stack>

                          {item.status !== 'done' && (
                            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1 }}>
                              <TextField
                                size="small" label="Title" fullWidth value={item.title} disabled={busy}
                                onChange={(e) => patch(item.id, { title: e.target.value })}
                              />
                              <Autocomplete
                                freeSolo fullWidth sx={{ sm: { maxWidth: 200 } }}
                                options={folderOptions}
                                inputValue={item.category}
                                disabled={busy}
                                onInputChange={(_, v) => patch(item.id, { category: v })}
                                renderInput={(p) => <TextField {...p} size="small" label="Folder" />}
                              />
                              <TextField
                                size="small" label="Tags" fullWidth value={item.tags} disabled={busy}
                                placeholder="safety, ppe"
                                onChange={(e) => patch(item.id, { tags: e.target.value })}
                              />
                            </Stack>
                          )}

                          {item.status === 'uploading' && (
                            <Box sx={{ mt: 1 }}>
                              <LinearProgress variant="determinate" value={item.progress} sx={{ height: 8, borderRadius: 4 }} />
                              <Typography variant="caption" color="text.secondary">
                                {item.progress}% · {formatBytes(item.loaded)} of {formatBytes(item.file.size)}
                              </Typography>
                            </Box>
                          )}
                        </Box>

                        <Stack direction="row" spacing={0}>
                          {item.status === 'uploading' ? (
                            <Tooltip title="Cancel upload">
                              <IconButton size="small" onClick={() => cancelOne(item.id)}><CloseRoundedIcon fontSize="small" /></IconButton>
                            </Tooltip>
                          ) : (
                            <>
                              {(item.status === 'error' || item.status === 'canceled') && (
                                <Tooltip title="Retry">
                                  <IconButton size="small" onClick={() => uploadOne(item)} disabled={busy}>
                                    <RefreshRoundedIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              )}
                              <Tooltip title="Remove from queue">
                                <IconButton size="small" onClick={() => removeItem(item.id)}><DeleteRoundedIcon fontSize="small" /></IconButton>
                              </Tooltip>
                            </>
                          )}
                        </Stack>
                      </Stack>
                    </Box>
                  )
                })}
              </Stack>

              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap alignItems="center">
                <Button variant="contained" size="large" onClick={uploadAll} disabled={busy || pendingCount === 0 || missingFolder}>
                  {busy ? 'Uploading…' : `Upload ${pendingCount} file${pendingCount === 1 ? '' : 's'}`}
                </Button>
                {busy && <Button color="error" onClick={cancelAll}>Cancel all</Button>}
                <Button onClick={clearFinished} disabled={!queue.some((i) => i.status === 'done')}>Clear finished</Button>
                {missingFolder && (
                  <Typography variant="caption" color="error.main">Set a folder for every file</Typography>
                )}
              </Stack>
            </>
          )}
        </Stack>
      </Paper>

      {/* ---------- filters ---------- */}
      <Stack spacing={1.25}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <TextField
            size="small" sx={{ flex: 1, minWidth: 220 }} placeholder="Search documents"
            value={query} onChange={(e) => setQuery(e.target.value)}
            InputProps={{
              startAdornment: <InputAdornment position="start"><SearchRoundedIcon fontSize="small" /></InputAdornment>,
              endAdornment: query ? (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setQuery('')}><CloseRoundedIcon fontSize="small" /></IconButton>
                </InputAdornment>
              ) : null,
            }}
          />
          <TextField
            select size="small" label="Folder" sx={{ minWidth: 170 }}
            value={filterCategory ?? ''} onChange={(e) => setFilterCategory(e.target.value || null)}
          >
            <MenuItem value="">All folders</MenuItem>
            {folderOptions.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
          </TextField>
          <TextField
            select size="small" label="Sort" sx={{ minWidth: 160 }}
            value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <MenuItem value="newest">Recently updated</MenuItem>
            <MenuItem value="title">Title A–Z</MenuItem>
            <MenuItem value="size">Largest first</MenuItem>
          </TextField>
          <FormControlLabel
            control={<Switch checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />}
            label="Show archived"
          />
          <Tooltip title="Save current filters as a view">
            <IconButton onClick={() => { setViewName(''); setViewDialog(true) }}><BookmarkRoundedIcon /></IconButton>
          </Tooltip>
        </Stack>

        {views.length > 0 && (
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
            {views.map((v) => (
              <Chip key={v.name} label={v.name} onClick={() => applyView(v)} onDelete={() => dropView(v.name)} variant="outlined" />
            ))}
          </Stack>
        )}
      </Stack>

      {/* ---------- bulk bar ---------- */}
      {selected.length > 0 && (
        <Paper sx={{
          p: 1.5, borderRadius: 3, border: '1px solid', borderColor: 'secondary.main',
          bgcolor: 'rgba(173,20,87,0.06)',
        }}>
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <Chip color="secondary" label={`${selected.length} selected`} />
            <Autocomplete
              freeSolo size="small" sx={{ minWidth: 200 }}
              options={folderOptions}
              inputValue={moveTarget}
              onInputChange={(_, v) => setMoveTarget(v)}
              renderInput={(p) => <TextField {...p} size="small" label="Move to folder" />}
            />
            <Button variant="contained" startIcon={<DriveFileMoveRoundedIcon />} disabled={!moveTarget.trim()} onClick={bulkMove}>
              Move
            </Button>
            <Button color="warning" startIcon={<ArchiveRoundedIcon />} onClick={() => runBatch(selected, 'archive')}>Archive</Button>
            <Button startIcon={<UnarchiveRoundedIcon />} onClick={() => runBatch(selected, 'restore')}>Restore</Button>
            <Button onClick={() => setSelected([])}>Clear</Button>
          </Stack>
        </Paper>
      )}

      {/* ---------- list ---------- */}
      {loading && (
        <Stack spacing={1.5}>
          {[0, 1, 2].map((i) => (
            <Paper key={i} sx={{ p: 2, borderRadius: 3 }}>
              <Stack direction="row" spacing={2} alignItems="center">
                <CircularProgress size={22} />
                <Typography variant="body2" color="text.secondary">Loading documents…</Typography>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}

      {!loading && sorted.length === 0 && (
        <Alert severity="info">
          {totalDocs === 0 ? 'No documents yet — drop the first files above.' : 'Nothing matches the current filters.'}
        </Alert>
      )}

      {!loading && sorted.length > 0 && (
        <Stack spacing={1.25}>
          <Stack direction="row" alignItems="center" spacing={1}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={allVisibleSelected}
                  indeterminate={selected.length > 0 && !allVisibleSelected}
                  onChange={(e) => setSelected(e.target.checked ? sorted.map((d) => d.id) : [])}
                />
              }
              label={<Typography variant="body2" color="text.secondary">Showing {sorted.length} of {total}</Typography>}
            />
          </Stack>

          {sorted.map((doc) => {
            const kind = fileKind(doc.mime_type, doc.file_name)
            return (
              <Card key={doc.id} variant="outlined" sx={{
                borderRadius: 3, opacity: doc.is_archived ? 0.72 : 1,
                borderColor: selected.includes(doc.id) ? 'secondary.main' : 'divider',
                transition: 'box-shadow .12s, border-color .12s', '&:hover': { boxShadow: 4 },
              }}>
                <CardContent>
                  <Stack direction="row" spacing={1.25} alignItems="flex-start">
                    <Checkbox checked={selected.includes(doc.id)} onChange={() => toggleSelect(doc.id)} sx={{ p: 0.5, mt: 0.25 }} />
                    <Avatar variant="rounded" sx={{ bgcolor: KIND_COLOR[kind], width: 46, height: 46, flexShrink: 0 }}>
                      {kindIcon(kind)}
                    </Avatar>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography fontWeight={700} sx={{ wordBreak: 'break-word' }}>{doc.title}</Typography>
                      <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                        <Chip size="small" label={KIND_LABEL[kind]} sx={{ bgcolor: KIND_COLOR[kind], color: '#fff', fontWeight: 700 }} />
                        <Chip size="small" variant="outlined" icon={<FolderRoundedIcon />} label={doc.category} />
                        <Chip size="small" variant="outlined" icon={<HistoryRoundedIcon />} label={`v${doc.version}`} />
                        {doc.is_archived && <Chip size="small" color="warning" label="Archived" />}
                        <Typography variant="caption" color="text.secondary">
                          {formatBytes(doc.size_bytes)} · {formatDate(doc.updated_at)}
                        </Typography>
                      </Stack>
                      {doc.description && (
                        <Typography variant="body2" color="text.secondary" sx={{
                          mt: 0.75, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                        }}>
                          {doc.description}
                        </Typography>
                      )}
                      <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 1.25 }}>
                        <Button size="small" variant="contained" onClick={() => setViewDoc(doc)}>Open</Button>
                        <Button size="small" startIcon={<EditRoundedIcon />} onClick={() => {
                          setEditDoc(doc)
                          setEditForm({
                            title: doc.title, category: doc.category,
                            tags: (doc.tags ?? []).join(', '), description: doc.description ?? '',
                          })
                        }}>Edit</Button>
                        <Button size="small" startIcon={<HistoryRoundedIcon />} onClick={() => {
                          setVersionDoc(doc); setVersionFile(null); setVersionNote(''); setVersionProgress(0)
                        }}>New version</Button>
                        <Tooltip title="Download">
                          <span>
                            <IconButton size="small" onClick={() => quickDownload(doc)} disabled={downloadingId === doc.id}>
                              {downloadingId === doc.id ? <CircularProgress size={20} /> : <DownloadRoundedIcon fontSize="small" />}
                            </IconButton>
                          </span>
                        </Tooltip>
                        {doc.is_archived ? (
                          <Tooltip title="Restore">
                            <IconButton size="small" color="success" onClick={() => runBatch([doc.id], 'restore')}>
                              <UnarchiveRoundedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        ) : (
                          <Tooltip title="Archive">
                            <IconButton size="small" color="warning" onClick={() => setArchiveDoc(doc)}>
                              <ArchiveRoundedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Stack>
                    </Box>
                  </Stack>
                </CardContent>
              </Card>
            )
          })}

          {docs.length < total && (
            <Button variant="outlined" size="large" onClick={loadMore} disabled={loadingMore}>
              {loadingMore ? 'Loading…' : `Load more (${total - docs.length})`}
            </Button>
          )}
        </Stack>
      )}

      {/* ---------- edit ---------- */}
      <Dialog open={!!editDoc} onClose={() => setEditDoc(null)} fullWidth maxWidth="sm">
        <DialogTitle>Edit document</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField fullWidth label="Title" value={editForm.title}
              onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
            <Autocomplete
              freeSolo fullWidth options={folderOptions}
              inputValue={editForm.category}
              onInputChange={(_, v) => setEditForm({ ...editForm, category: v })}
              renderInput={(p) => <TextField {...p} label="Folder" helperText="Changing the folder moves the document" />}
            />
            <TextField fullWidth label="Tags (comma separated)" value={editForm.tags}
              onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })} />
            <TextField fullWidth multiline minRows={3} label="Description" value={editForm.description}
              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setEditDoc(null)}>Cancel</Button>
          <Button variant="contained" disabled={!editForm.title.trim() || !editForm.category.trim()} onClick={submitEdit}>Save</Button>
        </DialogActions>
      </Dialog>

      {/* ---------- new version ---------- */}
      <Dialog open={!!versionDoc} onClose={() => { if (!versionBusy) setVersionDoc(null) }} fullWidth maxWidth="sm">
        <DialogTitle>New version — {versionDoc?.title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <Alert severity="info">Version {versionDoc?.version} stays in history. The new file becomes version {(versionDoc?.version ?? 0) + 1}.</Alert>
            <Button variant="outlined" startIcon={<UploadFileRoundedIcon />} component="label" disabled={versionBusy}>
              {versionFile ? 'Choose another file' : 'Choose file'}
              <input
                hidden type="file" accept={ALLOWED_EXT.map((e) => `.${e}`).join(',')}
                onChange={(e) => { const f = e.target.files?.[0] ?? null; setVersionFile(f); e.target.value = '' }}
              />
            </Button>
            {versionFile && (
              <Typography variant="body2">
                {versionFile.name} · {formatBytes(versionFile.size)}
                {validateFile(versionFile) && <Box component="span" sx={{ color: 'error.main' }}> — {validateFile(versionFile)}</Box>}
              </Typography>
            )}
            <TextField fullWidth multiline minRows={2} label="What changed" value={versionNote}
              disabled={versionBusy} onChange={(e) => setVersionNote(e.target.value)} />
            {versionBusy && (
              <Box>
                <LinearProgress variant="determinate" value={versionProgress} sx={{ height: 8, borderRadius: 4 }} />
                <Typography variant="caption" color="text.secondary">{versionProgress}%</Typography>
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setVersionDoc(null)} disabled={versionBusy}>Cancel</Button>
          <Button
            variant="contained" disabled={!versionFile || versionBusy || !!validateFile(versionFile ?? new File([], 'x'))}
            onClick={submitVersion}
          >
            {versionBusy ? 'Uploading…' : 'Upload version'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---------- archive confirm ---------- */}
      <Dialog open={!!archiveDoc} onClose={() => setArchiveDoc(null)} fullWidth maxWidth="xs">
        <DialogTitle>Archive “{archiveDoc?.title}”?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            The document disappears from the library for regular users. The file and all versions stay on the server
            and can be restored at any time.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setArchiveDoc(null)}>Cancel</Button>
          <Button color="warning" variant="contained" onClick={() => {
            if (archiveDoc) runBatch([archiveDoc.id], 'archive')
            setArchiveDoc(null)
          }}>Archive</Button>
        </DialogActions>
      </Dialog>

      {/* ---------- save view ---------- */}
      <Dialog open={viewDialog} onClose={() => setViewDialog(false)} fullWidth maxWidth="xs">
        <DialogTitle>Save current view</DialogTitle>
        <DialogContent>
          <TextField autoFocus fullWidth sx={{ mt: 1 }} label="View name" placeholder="Safety PDFs"
            value={viewName} onChange={(e) => setViewName(e.target.value)} />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setViewDialog(false)}>Cancel</Button>
          <Button variant="contained" disabled={!viewName.trim()} onClick={saveView}>Save</Button>
        </DialogActions>
      </Dialog>
      <LibraryActivity />
      <Dialog open={importOpen} onClose={closeImport} fullWidth maxWidth="sm">
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <FolderOpenRoundedIcon fontSize="small" /> Import from inbox
        </DialogTitle>
        <DialogContent>
          {importLoading && (
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
              <CircularProgress size={22} />
              <Typography variant="body2" color="text.secondary">Scanning the inbox on the server…</Typography>
            </Stack>
          )}

          {!importLoading && !importPreview && (
            <Alert severity="warning" sx={{ mt: 1 }}>
              Could not read the inbox. Close this window and try again.
            </Alert>
          )}

          {!importLoading && importPreview && (
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              <Box>
                <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                  <b>Upload over SFTP to:</b> {importPreview.inbox_host_path}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
                  Seen by the backend as {importPreview.inbox_dir} (inside the container)
                </Typography>
              </Box>

              {importPreview.files.length === 0 ? (
                <Alert severity="info">
                  The inbox is empty. Upload files over SFTP into per-category folders
                  (Books, Protocols, Instruments…), then press Rescan.
                </Alert>
              ) : (
                <>
                  <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
                    <Chip size="small" color="success" label={`${importPreview.ready_count} ready`} />
                    <Chip size="small" variant="outlined" label={`${importPreview.files.length} found`} />
                    {leftoverFiles.length > 0 && (
                      <Chip size="small" color="warning" label={`${leftoverFiles.length} leftover · ${formatBytes(leftoverBytes)}`} />
                    )}
                  </Stack>

                  {purgeResult && (
                    <Alert severity={purgeResult.failed > 0 ? 'warning' : 'success'}>
                      Removed <b>{purgeResult.deleted}</b> file{purgeResult.deleted === 1 ? '' : 's'} ·
                      freed <b>{formatBytes(purgeResult.freed_bytes)}</b>
                      {purgeResult.failed > 0 && <> · failed <b>{purgeResult.failed}</b></>}
                    </Alert>
                  )}

                  <Stack spacing={0.75} sx={{ maxHeight: 340, overflow: 'auto', pr: 0.5, ...scrollbar }}>
                    {importPreview.files.map((f) => (
                      <Box
                        key={f.rel_path}
                        sx={{
                          p: 1.25, borderRadius: 2, border: '1px solid', borderColor: 'divider',
                          bgcolor: f.status === 'ready' ? 'background.paper' : 'action.hover',
                        }}
                      >
                        <Stack direction="row" spacing={1} alignItems="flex-start">
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" fontWeight={700} sx={{ wordBreak: 'break-word' }}>
                              {f.file_name}
                            </Typography>
                            <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap sx={{ mt: 0.25 }}>
                              <Chip size="small" variant="outlined" icon={<FolderRoundedIcon />} label={f.category} />
                              <Typography variant="caption" color="text.secondary">
                                {formatBytes(f.size_bytes)}
                              </Typography>
                            </Stack>
                            {f.reason && (
                              <Typography variant="caption" color="text.secondary" display="block">
                                {f.reason}
                              </Typography>
                            )}
                          </Box>
                          {f.status === 'ready' && <Chip size="small" color="success" label="ready" />}
                          {f.status === 'duplicate' && <Chip size="small" label="duplicate" />}
                          {f.status === 'unsupported' && <Chip size="small" color="warning" label="unsupported" />}
                          {f.status === 'too_large' && <Chip size="small" color="error" label="too large" />}
                        </Stack>
                      </Box>
                    ))}
                  </Stack>
                </>
              )}

              {importResult && (
                <>
                  <Divider />
                  <Alert severity={importResult.failed > 0 ? 'warning' : 'success'}>
                    Created <b>{importResult.created}</b> · skipped <b>{importResult.skipped}</b> ·
                    failed <b>{importResult.failed}</b> · text indexed in <b>{importResult.indexed}</b>
                  </Alert>
                  <Stack spacing={0.5} sx={{ maxHeight: 200, overflow: 'auto', pr: 0.5, ...scrollbar }}>
                    {importResult.items.map((it) => (
                      <Stack key={it.rel_path} direction="row" spacing={1} alignItems="center">
                        <Chip
                          size="small"
                          color={it.status === 'created' ? 'success' : it.status === 'error' ? 'error' : 'default'}
                          label={it.status}
                        />
                        <Typography variant="caption" sx={{ flex: 1, minWidth: 0 }} noWrap title={it.file_name}>
                          {it.file_name}
                        </Typography>
                        {it.reason && (
                          <Typography variant="caption" color="text.secondary" noWrap sx={{ maxWidth: 140 }} title={it.reason}>
                            {it.reason}
                          </Typography>
                        )}
                      </Stack>
                    ))}
                  </Stack>
                </>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, flexWrap: 'wrap', gap: 1 }}>
          <Button onClick={openImport} disabled={importLoading || importBusy || purgeBusy}>Rescan</Button>
          {leftoverFiles.length > 0 && (
            <Button
              color="warning" startIcon={<DeleteRoundedIcon />}
              onClick={() => setPurgeConfirm(true)}
              disabled={importLoading || importBusy || purgeBusy}
            >
              {purgeBusy ? 'Removing…' : `Remove leftovers (${leftoverFiles.length})`}
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <Button onClick={closeImport} disabled={importBusy || purgeBusy}>Close</Button>
          <Button
            variant="contained" startIcon={<FolderOpenRoundedIcon />}
            disabled={importLoading || importBusy || purgeBusy || !importPreview || importPreview.ready_count === 0}
            onClick={runImport}
          >
            {importBusy ? 'Importing…' : `Import ${importPreview?.ready_count ?? 0}`}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={purgeConfirm} onClose={() => { if (!purgeBusy) setPurgeConfirm(false) }} fullWidth maxWidth="sm">
        <DialogTitle>Remove {leftoverFiles.length} leftover file{leftoverFiles.length === 1 ? '' : 's'}?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Alert severity="warning">
              These files are permanently deleted from the server inbox — {formatBytes(leftoverBytes)} will be freed.
              Files marked <b>ready</b> are never touched. Documents already in the library are not affected.
            </Alert>
            <Stack spacing={0.75} sx={{ maxHeight: 300, overflow: 'auto', pr: 0.5, ...scrollbar }}>
              {leftoverFiles.map((f) => (
                <Box key={f.rel_path} sx={{ p: 1.25, borderRadius: 2, border: '1px solid', borderColor: 'divider' }}>
                  <Stack direction="row" spacing={1} alignItems="flex-start">
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={700} sx={{ wordBreak: 'break-word' }}>
                        {f.file_name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        {f.category} · {formatBytes(f.size_bytes)}{f.reason ? ` · ${f.reason}` : ''}
                      </Typography>
                    </Box>
                    <Chip
                      size="small"
                      color={f.status === 'too_large' ? 'error' : f.status === 'unsupported' ? 'warning' : 'default'}
                      label={f.status}
                    />
                  </Stack>
                </Box>
              ))}
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setPurgeConfirm(false)} disabled={purgeBusy}>Keep files</Button>
          <Button color="error" variant="contained" startIcon={<DeleteRoundedIcon />} onClick={runPurge} disabled={purgeBusy}>
            {purgeBusy ? 'Removing…' : `Delete ${leftoverFiles.length}`}
          </Button>
        </DialogActions>
      </Dialog>
      <DocumentDialog doc={viewDoc} onClose={() => setViewDoc(null)} />

      <Snackbar
        open={!!notice}
        autoHideDuration={6000}
        onClose={() => { setNotice(null); setLastAction(null) }}
        message={notice ?? ''}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        action={lastAction ? (
          <Button color="inherit" size="small" onClick={undoLast}>Undo</Button>
        ) : (
          <IconButton size="small" color="inherit" onClick={() => setNotice(null)}><CloseRoundedIcon fontSize="small" /></IconButton>
        )}
      />
    </Stack>
  )
}