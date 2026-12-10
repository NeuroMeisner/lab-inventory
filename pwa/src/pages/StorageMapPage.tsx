import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Chip, Paper, Stack, Typography,
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { useNavigate } from 'react-router-dom'
import { api, errorDetail } from '../api/client'

interface LocationCount { location: string; package_count: number }

// Мебель с нумерацией полок СВЕРХУ ВНИЗ (01 = верхняя)
const TOP_DOWN = new Set(['RF', 'FZ'])

const ROOM_TYPES: Record<string, string> = {
  S: 'Warehouse', C: 'Cell room', L: 'Laboratory', W: 'Office',
}
const FURNITURE_TYPES: Record<string, string> = {
  C: 'Cabinet', R: 'Rack', T: 'Table', D: 'Drawer', F: 'Fume hood', RF: 'Fridge', FZ: 'Freezer',
}

const roomLabel = (room: string) =>
  `${room} · ${ROOM_TYPES[room.replace(/[0-9]/g, '')] ?? 'Room'}`
const furnitureLabel = (f: string) =>
  `${f} · ${FURNITURE_TYPES[f.replace(/[0-9]/g, '')] ?? 'Furniture'}`

function ShelfStack({ room, furniture, shelfMap }: {
  room: string; furniture: string; shelfMap: Map<string, number>
}) {
  const navigate = useNavigate()
  const topDown = TOP_DOWN.has(furniture.replace(/[0-9]/g, ''))
  const shelves = Array.from(shelfMap.entries()).sort((a, b) =>
    topDown ? a[0].localeCompare(b[0]) : b[0].localeCompare(a[0])
  )
  return (
    <Stack spacing={0.5}>
      {shelves.map(([shelf, count]) => (
        <Paper
          key={shelf}
          onClick={() => navigate(`/location/${room}-${furniture}-${shelf}`)}
          sx={{
            px: 1.5, py: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            cursor: 'pointer', border: '1px solid', borderColor: 'divider',
            bgcolor: count > 0 ? 'action.selected' : 'background.default',
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <Typography variant="body2" fontWeight={600}>Shelf {shelf}</Typography>
          <Chip
            size="small"
            label={`${count} pkg`}
            color={count > 0 ? 'primary' : 'default'}
            variant={count > 0 ? 'filled' : 'outlined'}
          />
        </Paper>
      ))}
    </Stack>
  )
}

export default function StorageMapPage() {
  const navigate = useNavigate()
  const [data, setData] = useState<LocationCount[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    setLoading(true); setError(null)
    api.get('/locations/summary')
      .then((r) => setData(r.data))
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { load() }, [load])

  // room -> furniture -> shelf -> count
  const tree = useMemo(() => {
    const rooms = new Map<string, Map<string, Map<string, number>>>()
    for (const { location, package_count } of data) {
      const parts = location.split('-')
      const room = parts[0]; const furniture = parts[1]; const shelf = parts[2]
      if (!room || !furniture || !shelf) continue
      if (!rooms.has(room)) rooms.set(room, new Map())
      const furnMap = rooms.get(room)!
      if (!furnMap.has(furniture)) furnMap.set(furniture, new Map())
      const shelfMap = furnMap.get(furniture)!
      shelfMap.set(shelf, (shelfMap.get(shelf) ?? 0) + package_count)
    }
    return rooms
  }, [data])

  return (
    <Stack spacing={2}>
      <Typography variant="h5" fontWeight={700}>Storage map</Typography>

      {loading && <Typography color="text.secondary">Loading…</Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {!loading && !error && data.length === 0 && (
        <Alert severity="info">No placed packages yet.</Alert>
      )}

      {!loading && !error && Array.from(tree.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([room, furnMap]) => (
          <Accordion key={room} defaultExpanded disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography fontWeight={700}>{roomLabel(room)}</Typography>
            </AccordionSummary>
            <AccordionDetails>
              <Stack spacing={2}>
                {Array.from(furnMap.entries())
                  .sort((a, b) => a[0].localeCompare(b[0]))
                  .map(([furniture, shelfMap]) => {
                    const total = Array.from(shelfMap.values()).reduce((s, v) => s + v, 0)
                    return (
                      <Paper key={furniture} variant="outlined" sx={{ p: 1.5 }}>
                        <Stack
                          direction="row" justifyContent="space-between" alignItems="center"
                          onClick={() => navigate(`/location/${room}-${furniture}`)}
                          sx={{ cursor: 'pointer', mb: 1 }}
                        >
                          <Typography fontWeight={700}>{furnitureLabel(furniture)}</Typography>
                          <Chip size="small" label={`${total} pkg`} />
                        </Stack>
                        <ShelfStack room={room} furniture={furniture} shelfMap={shelfMap} />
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