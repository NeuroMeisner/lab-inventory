import { describe, it, expect } from 'vitest'
import { cacheSet, cacheGet, cacheDelete } from './idbCache'

describe('idbCache (memory fallback in node)', () => {
  it('set/get roundtrip', async () => {
    await cacheSet('k1', { a: 1 })
    const got = await cacheGet<{ a: number }>('k1')
    expect(got?.value.a).toBe(1)
    expect(got?.savedAt).toBeTypeOf('number')
  })

  it('returns null for missing key', async () => {
    expect(await cacheGet('definitely-missing')).toBeNull()
  })

  it('respects TTL', async () => {
    await cacheSet('k2', 'x')
    // ttl = -1 означает «всё уже устарело»
    expect(await cacheGet('k2', -1)).toBeNull()
  })

  it('delete removes entry', async () => {
    await cacheSet('k3', 1)
    await cacheDelete('k3')
    expect(await cacheGet('k3')).toBeNull()
  })
})