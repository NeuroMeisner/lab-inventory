import { useCallback, useEffect, useState } from 'react'
import { Alert, Skeleton, Stack, Typography } from '@mui/material'
import { api, errorDetail } from '../api/client'
import type { PackageInfo } from '../api/types'
import PackageCard from '../components/PackageCard'
import StaleDataAlert from '../components/StaleDataAlert'
import { cacheGet, cacheSet } from '../utils/idbCache'
import { sortByFefo } from '../utils/fefo'
import { useAuthStore } from '../store/auth'

const CACHE_KEY = 'my-packages'

export default function MyPackages() {
  const user = useAuthStore((s) => s.user)
  const [items, setItems] = useState<PackageInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [stale, setStale] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await api.get('/packages', { params: { limit: 200 } })
      const mine = r.data.items.filter(
        (p: PackageInfo) => p.reserved_by_id === user?.id || p.created_by_id === user?.id,
      )
      const sorted = sortByFefo(mine)
      setItems(sorted)
      setError(null)
      setStale(false)
      setSavedAt(Date.now())
      await cacheSet(CACHE_KEY, sorted)
    } catch (e) {
      const cached = await cacheGet<PackageInfo[]>(CACHE_KEY)
      if (cached) {
        setItems(cached.value)
        setSavedAt(cached.savedAt)
        setStale(true)
        setError(null)
      } else {
        setError(errorDetail(e))
      }
    } finally {
      setLoading(false)
    }
  }, [user?.id])

  useEffect(() => {
    load()
    const onOnline = () => load()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [load])

  return (
    <Stack spacing={2}>
      <Typography variant="h5">My stock</Typography>

      {stale && <StaleDataAlert savedAt={savedAt} onRefresh={() => load()} />}

      {error && <Alert severity="error">{error}</Alert>}
      {loading && <Skeleton variant="rounded" height={120} />}
      {!loading && items.length === 0 && !error && (
        <Typography variant="body2" color="text.secondary">
          No packages reserved or registered by you.
        </Typography>
      )}
      {!loading &&
        items.map((p) => (
          <PackageCard key={p.id} pkg={p} currentUserId={user?.id} onUpdated={() => load()} />
        ))}
    </Stack>
  )
}