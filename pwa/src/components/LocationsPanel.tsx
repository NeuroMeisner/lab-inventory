import { useCallback, useEffect, useState } from 'react'
import {
  Alert, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, IconButton, Paper, Stack, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/Edit'
import DeleteIcon from '@mui/icons-material/Delete'
import { api, errorDetail } from '../api/client'
import type { LocationInfo } from '../api/types'

const EMPTY_FORM = { code: '', shelf_count: '', has_sections: false, note: '' }

export default function LocationsPanel() {
  const [items, setItems] = useState<LocationInfo[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [editItem, setEditItem] = useState<LocationInfo | null>(null)
  const [editForm, setEditForm] = useState({ shelf_count: '', has_sections: false, note: '' })
  const [deleteItem, setDeleteItem] = useState<LocationInfo | null>(null)

  const load = useCallback(() => {
    api.get('/locations').then((r) => setItems(r.data)).catch((e) => setError(errorDetail(e)))
  }, [])

  useEffect(() => { load() }, [load])

  const submitAdd = async () => {
    try {
      await api.post('/locations', {
        code: form.code,
        shelf_count: form.shelf_count ? Number(form.shelf_count) : null,
        has_sections: form.has_sections,
        note: form.note || null,
      })
      setAddOpen(false); setForm(EMPTY_FORM); setNotice('Location added'); load()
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
      setEditItem(null); setNotice('Location updated'); load()
    } catch (e) { setError(errorDetail(e)) }
  }

  const submitDelete = async () => {
    if (!deleteItem) return
    try {
      await api.delete(`/locations/${deleteItem.code}`)
      setDeleteItem(null); setNotice('Location deleted'); load()
    } catch (e) { setError(errorDetail(e)) }
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h6">Locations directory</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setForm(EMPTY_FORM); setAddOpen(true) }}>
          Add location
        </Button>
      </Stack>

      {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" onClose={() => setNotice(null)}>{notice}</Alert>}

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>Code</TableCell>
              <TableCell align="center">Shelves</TableCell>
              <TableCell align="center">Sections</TableCell>
              <TableCell>Note</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((loc) => (
              <TableRow key={loc.id}>
                <TableCell sx={{ fontWeight: 700 }}>{loc.code}</TableCell>
                <TableCell align="center">{loc.shelf_count}</TableCell>
                <TableCell align="center">{loc.has_sections ? <Chip size="small" label="A/B/C" /> : '—'}</TableCell>
                <TableCell>{loc.note ?? '—'}</TableCell>
                <TableCell align="right">
                  <IconButton size="small" onClick={() => {
                    setEditItem(loc)
                    setEditForm({ shelf_count: String(loc.shelf_count), has_sections: loc.has_sections, note: loc.note ?? '' })
                  }}><EditIcon fontSize="small" /></IconButton>
                  <IconButton size="small" onClick={() => setDeleteItem(loc)}><DeleteIcon fontSize="small" /></IconButton>
                </TableCell>
              </TableRow>
            ))}
            {items.length === 0 && (
              <TableRow><TableCell colSpan={5}><Typography color="text.secondary">No locations yet.</Typography></TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Paper>

      {/* Добавление */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Add location</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField fullWidth label="Code (ROOM-FURNITURE)" placeholder="L002-C01"
              value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
            <TextField fullWidth type="number" label="Shelf count (blank = default by type)"
              value={form.shelf_count} onChange={(e) => setForm({ ...form, shelf_count: e.target.value })} />
            <FormControlLabel control={<Checkbox checked={form.has_sections}
              onChange={(e) => setForm({ ...form, has_sections: e.target.checked })} />} label="Has sections (A/B/C)" />
            <TextField fullWidth label="Note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)}>Cancel</Button>
          <Button variant="contained" disabled={form.code.trim().length < 3} onClick={submitAdd}>Add</Button>
        </DialogActions>
      </Dialog>

      {/* Редактирование */}
      <Dialog open={!!editItem} onClose={() => setEditItem(null)} fullWidth maxWidth="xs">
        <DialogTitle>Edit {editItem?.code}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField fullWidth type="number" label="Shelf count"
              value={editForm.shelf_count} onChange={(e) => setEditForm({ ...editForm, shelf_count: e.target.value })} />
            <FormControlLabel control={<Checkbox checked={editForm.has_sections}
              onChange={(e) => setEditForm({ ...editForm, has_sections: e.target.checked })} />} label="Has sections (A/B/C)" />
            <TextField fullWidth label="Note" value={editForm.note}
              onChange={(e) => setEditForm({ ...editForm, note: e.target.value })} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditItem(null)}>Cancel</Button>
          <Button variant="contained" disabled={!editForm.shelf_count} onClick={submitEdit}>Save</Button>
        </DialogActions>
      </Dialog>

      {/* Удаление */}
      <Dialog open={!!deleteItem} onClose={() => setDeleteItem(null)}>
        <DialogTitle>Delete {deleteItem?.code}?</DialogTitle>
        <DialogContent>
          <Typography>Deleting is only possible if there are no packages at this location.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteItem(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={submitDelete}>Delete</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}