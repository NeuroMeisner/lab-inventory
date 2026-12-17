import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button,
  Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  IconButton, InputAdornment, Stack, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Tooltip, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/Edit'
import DeleteIcon from '@mui/icons-material/Delete'
import PrintIcon from '@mui/icons-material/Print'
import VisibilityIcon from '@mui/icons-material/Visibility'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import SearchIcon from '@mui/icons-material/Search'
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore'
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess'
import TuneIcon from '@mui/icons-material/Tune'
import { api, errorDetail } from '../api/client'
import type { LocationInfo } from '../api/types'
import LocationLabelDialog, { targetsForLocation, type LabelTarget } from './LocationLabelDialog'
import { LocationLabelPreview, useLocationLabel } from './LocationLabel'
import { printHtml } from '../utils/printLabel'

const DEFAULT_SHELVES: Record<string, number> = {
  C: 5, R: 5, T: 1, D: 1, F: 2, RF: 4, FZ: 4, B: 1, A: 5,
}
const FURNITURE_TYPES: Record<string, string> = {
  C: 'Cabinet', R: 'Rack', T: 'Table', D: 'Drawer', F: 'Fume hood',
  RF: 'Fridge', FZ: 'Freezer', B: 'Bin', A: 'Shelving unit',
}
const ROOM_TYPES: Record<string, string> = {
  S: 'Storage', C: 'Cell room', L: 'Laboratory', W: 'Office',
}

const letters = (s: string) => s.replace(/[0-9]/g, '')
const roomLabel = (room: string) => ROOM_TYPES[letters(room)] ?? 'Room'
const furnitureLabel = (code: string) => FURNITURE_TYPES[letters(code.split('-')[1] ?? '')] ?? 'Furniture'
const plural = (n: number) => `${n} package${n === 1 ? '' : 's'}`

const EMPTY_ADD = { room: '', furnType: '', furnNumber: '', shelf_count: '', has_sections: false, note: '' }

export default function LocationsPanel() {
  const [items, setItems] = useState<LocationInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string[]>([])

  const [addOpen, setAddOpen] = useState(false)
  const [add, setAdd] = useState(EMPTY_ADD)

  const [editItem, setEditItem] = useState<LocationInfo | null>(null)
  const [editForm, setEditForm] = useState({ shelf_count: '', has_sections: false, note: '' })
  const [editPreview, setEditPreview] = useState(false)

  const [deleteItem, setDeleteItem] = useState<LocationInfo | null>(null)
  const [printTargets, setPrintTargets] = useState<LabelTarget[] | null>(null)
  const [printInitial, setPrintInitial] = useState<string | undefined>(undefined)

  const load = useCallback(() => {
    api.get('/locations').then((r) => setItems(r.data)).catch((e) => setError(errorDetail(e)))
  }, [])

  useEffect(() => { load() }, [load])

  const roomOptions = useMemo(
    () => Array.from(new Set(items.map((i) => i.code.split('-')[0]))).sort(),
    [items],
  )
  const typeOptions = useMemo(
    () => Array.from(new Set([
      ...Object.keys(FURNITURE_TYPES),
      ...items.map((i) => letters(i.code.split('-')[1] ?? '')).filter(Boolean),
    ])).sort(),
    [items],
  )

  const groups = useMemo(() => {
    const q = query.trim().toUpperCase()
    const filtered = q ? items.filter((i) => i.code.includes(q)) : items
    const map = new Map<string, LocationInfo[]>()
    for (const loc of filtered) {
      const room = loc.code.split('-')[0] || '—'
      if (!map.has(room)) map.set(room, [])
      map.get(room)!.push(loc)
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([room, locs]) => ({
        room,
        locs: [...locs].sort((a, b) => a.code.localeCompare(b.code)),
        shelves: locs.reduce((s, l) => s + l.shelf_count, 0),
        packages: locs.reduce((s, l) => s + (l.package_count ?? 0), 0),
      }))
  }, [items, query])

  useEffect(() => {
    if (query.trim()) setExpanded(groups.map((g) => g.room))
  }, [query, groups])

  const toggle = (room: string) => (_: unknown, open: boolean) =>
    setExpanded((prev) => (open ? [...prev, room] : prev.filter((r) => r !== room)))

  const assembledCode = useMemo(() => {
    const room = add.room.trim().toUpperCase()
    const num = add.furnNumber.replace(/[^0-9]/g, '')
    if (!room || !add.furnType || num === '') return ''
    return `${room}-${add.furnType}${num.padStart(2, '0')}`
  }, [add])

  const pickType = (t: string | null) => {
    const type = t ?? ''
    setAdd((f) => ({
      ...f,
      furnType: type,
      shelf_count: type ? String(DEFAULT_SHELVES[type] ?? 1) : f.shelf_count,
    }))
  }

  const openPrintForRoom = (locs: LocationInfo[]) => {
    const targets = locs.flatMap((l) => targetsForLocation(l.code, l.shelf_count, l.note))
    setPrintInitial(targets[0]?.code)
    setPrintTargets(targets)
  }

  const openPrintForRow = (loc: LocationInfo) => {
    setPrintInitial(loc.code)
    setPrintTargets(targetsForLocation(loc.code, loc.shelf_count, loc.note))
  }

  const submitAdd = async () => {
    try {
      await api.post('/locations', {
        code: assembledCode,
        shelf_count: add.shelf_count ? Number(add.shelf_count) : null,
        has_sections: add.has_sections,
        note: add.note || null,
      })
      setNotice(`Location ${assembledCode} added`)
      setAddOpen(false); setAdd(EMPTY_ADD); load()
    } catch (e) { setError(errorDetail(e)) }
  }

  const submitEdit = async () => {
    if (!editItem) return
    try {
      await api.put(`/locations/${editItem.code}`, {
        shelf_count: Number(editForm.shelf_count),
        has_sections: editForm.has_sections,
        note: editForm.note || null,
      })
      setNotice('Location updated')
      setEditItem(null); setEditPreview(false); load()
    } catch (e) { setError(errorDetail(e)) }
  }

  const submitDelete = async () => {
    if (!deleteItem) return
    try {
      await api.delete(`/locations/${deleteItem.code}`)
      setNotice(`Location ${deleteItem.code} deleted`)
      setDeleteItem(null); load()
    } catch (e) { setError(errorDetail(e)); setDeleteItem(null) }
  }

  const editLabel = useLocationLabel(
    editItem?.code ?? '',
    editForm.shelf_count ? Number(editForm.shelf_count) : undefined,
    editForm.note || null,
  )

  const narrow = { padding: 'checkbox' as const }
  const compactBtn = { minWidth: 36, minHeight: 36, width: 36, height: 36 } as const

  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" useFlexGap gap={1}>
        <Typography variant="h6">Locations directory</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setAdd(EMPTY_ADD); setAddOpen(true) }}>
          Add location
        </Button>
      </Stack>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Stack direction="row" spacing={1} alignItems="center">
        <TextField
          fullWidth size="small" placeholder="Filter by code, e.g. L002"
          value={query} onChange={(e) => setQuery(e.target.value)}
          InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
        />
        <Tooltip title="Expand all">
          <IconButton onClick={() => setExpanded(groups.map((g) => g.room))}><UnfoldMoreIcon /></IconButton>
        </Tooltip>
        <Tooltip title="Collapse all">
          <IconButton onClick={() => setExpanded([])}><UnfoldLessIcon /></IconButton>
        </Tooltip>
      </Stack>

      {groups.length === 0 && (
        <Alert severity="info">
          {items.length === 0
            ? 'The directory is empty. Add a location, or seed the reference addresses on the server.'
            : 'Nothing matches the filter.'}
        </Alert>
      )}

      {groups.map((g) => (
        <Accordion
          key={g.room}
          expanded={expanded.includes(g.room)}
          onChange={toggle(g.room)}
          disableGutters
          variant="outlined"
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Stack direction="row" alignItems="center" spacing={0.75} flexWrap="wrap" useFlexGap sx={{ width: '100%', pr: 1 }}>
              <Typography fontWeight={800}>{g.room}</Typography>
              <Typography variant="body2" color="text.secondary">{roomLabel(g.room)}</Typography>
              <Chip size="small" label={`${g.locs.length} furniture`} />
              <Chip size="small" variant="outlined" label={`${g.shelves} shelves`} />
              <Chip
                size="small"
                color={g.packages > 0 ? 'primary' : 'default'}
                variant={g.packages > 0 ? 'filled' : 'outlined'}
                label={`${g.packages} pkg`}
              />
              <Tooltip title="Print address labels for this room">
                <IconButton
                  size="small"
                  onClick={(e) => { e.stopPropagation(); openPrintForRoom(g.locs) }}
                  onFocus={(e) => e.stopPropagation()}
                >
                  <PrintIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </Stack>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0, px: 1 }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Code</TableCell>
                  <TableCell align="center" sx={narrow}>Shelves</TableCell>
                  <TableCell align="center" sx={narrow}>Sect.</TableCell>
                  <TableCell>Note</TableCell>
                  <TableCell align="center" sx={narrow}>Packages</TableCell>
                  <TableCell align="center" sx={{ ...narrow, width: 44 }}>
                    <Tooltip title="Actions">
                      <TuneIcon fontSize="small" sx={{ display: 'block', mx: 'auto', color: 'text.secondary' }} />
                    </Tooltip>
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {g.locs.map((loc) => (
                  <TableRow key={loc.id} hover>
                    <TableCell>
                      <Typography variant="body2" fontWeight={700}>{loc.code}</Typography>
                      <Typography variant="caption" color="text.secondary">{furnitureLabel(loc.code)}</Typography>
                    </TableCell>
                    <TableCell align="center" sx={narrow}>{loc.shelf_count}</TableCell>
                    <TableCell align="center" sx={narrow}>{loc.has_sections ? 'A/B/C' : '—'}</TableCell>
                    <TableCell
                      sx={{
                        maxWidth: { xs: 72, sm: 130 },
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}
                      title={loc.note ?? ''}
                    >
                      {loc.note ?? '—'}
                    </TableCell>
                    <TableCell align="center" sx={narrow}>
                      {loc.package_count > 0
                        ? <Chip size="small" color="primary" label={loc.package_count} />
                        : <Typography variant="body2" color="text.disabled">0</Typography>}
                    </TableCell>
                    <TableCell align="center" sx={{ ...narrow, width: 44 }}>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={0}
                        alignItems="center"
                        justifyContent="center"
                      >
                        <Tooltip title="Print label" placement="left">
                          <IconButton size="small" sx={compactBtn} onClick={() => openPrintForRow(loc)}>
                            <PrintIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Edit" placement="left">
                          <IconButton size="small" sx={compactBtn} onClick={() => {
                            setEditItem(loc)
                            setEditPreview(false)
                            setEditForm({
                              shelf_count: String(loc.shelf_count),
                              has_sections: loc.has_sections,
                              note: loc.note ?? '',
                            })
                          }}>
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Delete" placement="left">
                          <IconButton size="small" sx={compactBtn} onClick={() => setDeleteItem(loc)}>
                            <DeleteIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </AccordionDetails>
        </Accordion>
      ))}

      {/* Add */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Add location</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Autocomplete
              freeSolo fullWidth
              options={roomOptions}
              inputValue={add.room}
              onInputChange={(_, v) => setAdd((f) => ({ ...f, room: v.toUpperCase().replace(/[^A-Z0-9]/g, '') }))}
              renderOption={(props, option) => (
                <li {...props} key={option}>
                  <Stack>
                    <Typography variant="body2" fontWeight={700}>{option}</Typography>
                    <Typography variant="caption" color="text.secondary">{roomLabel(option)}</Typography>
                  </Stack>
                </li>
              )}
              renderInput={(p) => <TextField {...p} label="Room" placeholder="L002" helperText="Pick an existing room or type a new one" />}
            />
            <Autocomplete
              fullWidth
              options={typeOptions}
              value={add.furnType || null}
              onChange={(_, v) => pickType(v)}
              getOptionLabel={(o) => o}
              renderOption={(props, option) => (
                <li {...props} key={option}>
                  <Stack>
                    <Typography variant="body2" fontWeight={700}>{option}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {FURNITURE_TYPES[option] ?? 'Furniture'} · default {DEFAULT_SHELVES[option] ?? 1} shelves
                    </Typography>
                  </Stack>
                </li>
              )}
              renderInput={(p) => <TextField {...p} label="Furniture type" placeholder="C" />}
            />
            <TextField
              fullWidth label="Furniture number" inputMode="numeric" placeholder="01"
              value={add.furnNumber}
              onChange={(e) => setAdd((f) => ({ ...f, furnNumber: e.target.value.replace(/[^0-9]/g, '').slice(0, 2) }))}
              helperText="Two digits, e.g. 01"
            />
            <Alert severity={assembledCode ? 'success' : 'info'} sx={{ alignItems: 'center' }}>
              Address: <b>{assembledCode || 'fill the fields above'}</b>
            </Alert>
            <TextField
              fullWidth type="number" label="Shelf count"
              value={add.shelf_count}
              onChange={(e) => setAdd((f) => ({ ...f, shelf_count: e.target.value }))}
              helperText="Pre-filled from furniture type; adjust if needed"
            />
            <FormControlLabel
              control={<Checkbox checked={add.has_sections} onChange={(e) => setAdd((f) => ({ ...f, has_sections: e.target.checked }))} />}
              label="Has sections (A/B/C)"
            />
            <TextField fullWidth label="Note" value={add.note} onChange={(e) => setAdd((f) => ({ ...f, note: e.target.value }))} />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={!assembledCode} onClick={submitAdd}>Add</Button>
        </DialogActions>
      </Dialog>

      {/* Edit */}
      <Dialog open={!!editItem} onClose={() => { setEditItem(null); setEditPreview(false) }} fullWidth maxWidth="xs">
        <DialogTitle>Edit {editItem?.code}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField
              fullWidth type="number" label="Shelf count"
              value={editForm.shelf_count}
              onChange={(e) => setEditForm({ ...editForm, shelf_count: e.target.value })}
            />
            <FormControlLabel
              control={<Checkbox checked={editForm.has_sections} onChange={(e) => setEditForm({ ...editForm, has_sections: e.target.checked })} />}
              label="Has sections (A/B/C)"
            />
            <TextField
              fullWidth label="Note" value={editForm.note}
              onChange={(e) => setEditForm({ ...editForm, note: e.target.value })}
            />
            {editPreview && editItem && (
              <Box sx={{ display: 'flex', justifyContent: 'center', pt: 0.5 }}>
                <LocationLabelPreview
                  address={editItem.code}
                  shelfCount={editForm.shelf_count ? Number(editForm.shelf_count) : undefined}
                  note={editForm.note || null}
                />
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          {editPreview ? (
            <Button
              variant="contained" startIcon={<PrintIcon />}
              disabled={!editLabel.ready}
              onClick={() => printHtml(editLabel.doc)}
            >
              Print label
            </Button>
          ) : (
            <Button variant="outlined" startIcon={<VisibilityIcon />} onClick={() => setEditPreview(true)}>
              Preview label
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <Button onClick={() => { setEditItem(null); setEditPreview(false) }}>Cancel</Button>
          <Button variant="contained" disabled={!editForm.shelf_count} onClick={submitEdit}>Save</Button>
        </DialogActions>
      </Dialog>

      {/* Delete */}
      <Dialog open={!!deleteItem} onClose={() => setDeleteItem(null)} fullWidth maxWidth="xs">
        <DialogTitle>Delete {deleteItem?.code}?</DialogTitle>
        <DialogContent>
          {deleteItem && (deleteItem.package_count > 0 ? (
            <Alert severity="error">
              This address cannot be deleted: <b>{plural(deleteItem.package_count)}</b>{' '}
              {deleteItem.package_count === 1 ? 'is' : 'are'} still stored here. Move{' '}
              {deleteItem.package_count === 1 ? 'it' : 'them'} to another address first.
            </Alert>
          ) : (
            <Alert severity="success">
              This location is empty — no packages are stored here. It can be safely deleted.
            </Alert>
          ))}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteItem(null)}>Cancel</Button>
          <Button
            color="error" variant="contained"
            disabled={!!deleteItem && deleteItem.package_count > 0}
            onClick={submitDelete}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>

      <LocationLabelDialog
        open={!!printTargets}
        onClose={() => setPrintTargets(null)}
        targets={printTargets ?? []}
        initialCode={printInitial}
      />
    </Stack>
  )
}