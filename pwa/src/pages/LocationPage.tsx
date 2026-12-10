import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, IconButton, Stack, Typography,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { useNavigate, useParams } from 'react-router-dom'
import { api, errorDetail } from '../api/client'
import type { PackageInfo } from '../api/types'
import PackageCard from '../components/PackageCard'
import { useAuthStore } from '../store/auth'

export default function LocationPage() {
  const { code } = useParams()
  const location = decodeURIComponent(code ?? '')
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const [packages, setPackages] = useState<PackageInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Контейнер целиком (ПОМЕЩЕНИЕ-МЕБЕЛЬ) = 2 сегмента → спойлеры по полкам.
  // Полка/секция = 3+ сегментов → плоский список.
  const isContainer = location.split('-').length <= 2

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    api.get('/packages', { params: { location_prefix: location, limit: 200 } })
      .then((r) => setPackages(r.data.items))
      .catch((e) => setError(errorDetail(e)))
      .finally(() => setLoading(false))
  }, [location])

  useEffect(() => { load() }, [load])

  const shelves = useMemo(() => {
    const map = new Map<string, PackageInfo[]>()
    for (const pkg of packages) {
      const shelf = (pkg.location ?? '').split('-')[2] ?? '—'
      if (!map.has(shelf)) map.set(shelf, [])
      map.get(shelf)!.push(pkg)
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [packages])

  return (
    <Stack spacing={2}>
      <Stack direction="row" alignItems="center" spacing={1}>
        <IconButton onClick={() => navigate('/scan')} aria-label="back"><ArrowBackIcon /></IconButton>
        <Typography variant="h5" fontWeight={700}>{location}</Typography>
      </Stack>

      {loading && <Typography color="text.secondary">Loading…</Typography>}
      {error && <Alert severity="error">{error}</Alert>}

      {!loading && !error && packages.length === 0 && (
        <Alert severity="info">No packages at this location.</Alert>
      )}

      {!loading && !error && isContainer && shelves.map(([shelf, pkgs]) => (
        <Accordion key={shelf} defaultExpanded disableGutters>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography fontWeight={700}>Shelf {shelf} · {pkgs.length}</Typography>
          </AccordionSummary>
          <AccordionDetails>
            <Stack spacing={1.5}>
              {pkgs.map((p) => (
                <PackageCard key={p.id} pkg={p} onUpdated={load} currentUserId={user?.id} />
              ))}
            </Stack>
          </AccordionDetails>
        </Accordion>
      ))}

      {!loading && !error && !isContainer && (
        <Stack spacing={1.5}>
          {packages.map((p) => (
            <PackageCard key={p.id} pkg={p} onUpdated={load} currentUserId={user?.id} />
          ))}
        </Stack>
      )}
    </Stack>
  )
}