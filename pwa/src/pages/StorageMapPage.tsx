import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Chip, Paper, Stack, Typography,
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { useNavigate } from 'react-router-dom'
import { api, errorDetail } from '../api/client'
import type { MapLocation } from '../api/types'

const TOP_DOWN = new Set(['RF', 'FZ'])
const ROOM_TYPES: Record<string, string> = { S: 'Warehouse', C: 'Cell room', L: 'Laboratory', W: 'Office' }
const FURNITURE_TYPES: Record<string, string> = {
  C: 'Cabinet', R: 'Rack', T: 'Table', D: 'Drawer', F: 'Fume hood', RF: 'Fridge', FZ: 'Freezer',
}
const roomLabel = (r: string) => `${r} · ${ROOM_TYPES[r.replace(/[0-9]/g, '')] ?? 'Room'}`
const furnitureLabel = (f: string) => `${f} · ${FURNITURE_TYPES[f.replace(/[0-9]/g, '')] ?? 'Furniture'}`

export default function StorageMapPage() {
  const navigate = useNavigate()
  const [data, setData] = useState<MapLocation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true); setError(null)
    api.get('/locations/map')
      .then((r) => setData(r.data))
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  const rooms = useMemo(() => {
    const m = new Map<string, MapLocation[]>()
    for (const loc of data) {
      if (!m.has(loc.room)) m.set(loc.room, [])
      m.get(loc.room)!.push(loc)
    }
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [data])

  return (
    <Stack spacing={2}>
      <Typography variant="h5" fontWeight={700}>Storage map</Typography>

      {loading && <Typography color="text.secondary">Loading…</Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && data.length === 0 && (
        <Alert severity="info">No locations yet. Add them in Admin → Locations.</Alert>
      )}

      {!loading && !error && rooms.map(([room, locs]) => (
        <Accordion key={room} defaultExpanded disableGutters>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography fontWeight={700}>{roomLabel(room)}</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={2}>
              {locs.sort((a, b) => a.code.localeCompare(b.code)).map((loc) => {
                const topDown = TOP_DOWN.has(loc.furniture.replace(/[0-9]/g, ''))
                const shelves = topDown ? loc.shelves : [...loc.shelves].reverse()
                const total = loc.shelves.reduce((s, x) => s + x.package_count, 0)
                return (
                  <Paper key={loc.code} variant="outlined" sx={{ p: 1.5 }}>
                    <Stack
                      direction="row" justifyContent="space-between" alignItems="center"
                      onClick={() => navigate(`/location/${loc.code}`)}
                      sx={{ cursor: 'pointer', mb: 1 }}
                    >
                      <Typography fontWeight={700}>{furnitureLabel(loc.furniture)}</Typography>
                      <Stack direction="row" spacing={0.5}>
                        {!loc.in_directory && <Chip size="small" color="warning" label="not in directory" />}
                        <Chip size="small" label={`${total} pkg`} />
                      </Stack>
                    </Stack>
                    <Stack spacing={0.5}>
                      {shelves.map((s) => (
                        <Paper
                          key={s.shelf}
                          onClick={() => navigate(`/location/${loc.code}-${s.shelf}`)}
                          sx={{
                            px: 1.5, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                            cursor: 'pointer', border: '1px solid', borderColor: 'divider',
                            bgcolor: s.package_count > 0 ? 'action.selected' : 'background.default',
                            opacity: s.package_count > 0 ? 1 : 0.55,
                            '&:hover': { bgcolor: 'action.hover' },
                          }}
                        >
                          <Typography variant="body2" fontWeight={600}>Shelf {s.shelf}</Typography>
                          <Chip
                            size="small"
                            label={`${s.package_count} pkg`}
                            color={s.package_count > 0 ? 'primary' : 'default'}
                            variant={s.package_count > 0 ? 'filled' : 'outlined'}
                          />
                        </Paper>
                      ))}
                    </Stack>
                  </Paper>
                )
              })}
            </Stack>
          </AccordionDetails>
        </Accordion>
      ))}
    </Stack>
  )
}