import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.hoisted(() => {
  if (typeof (globalThis as any).localStorage === 'undefined') {
    const store = new Map<string, string>()
    ;(globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    }
  }
})

vi.mock('../api/client', () => ({
  api: { post: vi.fn() },
  errorDetail: (e: any) => String(e?.message ?? e),
}))

import { api } from '../api/client'
import { useOutboxStore } from './outbox'

const mockedPost = api.post as any

describe('outbox offline queue', () => {
  beforeEach(() => {
    useOutboxStore.setState({ items: [], failed: [], lastError: null })
    mockedPost.mockReset()
  })

  it('enqueue generates an idempotency key', () => {
    useOutboxStore.getState().enqueue({ packageId: 1, packageCode: 'PKG-00001', amount: '5', grantId: null })
    const items = useOutboxStore.getState().items
    expect(items).toHaveLength(1)
    expect(items[0].id).toBeTruthy()
  })

  it('flush sends idempotency_key and removes item on success', async () => {
    mockedPost.mockResolvedValue({ data: {} })
    useOutboxStore.getState().enqueue({ packageId: 1, packageCode: 'PKG-00001', amount: '5', grantId: null })
    const key = useOutboxStore.getState().items[0].id
    await useOutboxStore.getState().flush()
    expect(mockedPost).toHaveBeenCalledTimes(1)
    expect(mockedPost.mock.calls[0][1].idempotency_key).toBe(key)
    expect(useOutboxStore.getState().items).toHaveLength(0)
  })

  it('server rejection moves item to failed history', async () => {
    mockedPost.mockRejectedValue({ response: { status: 400, data: { detail: 'Not enough stock' } } })
    useOutboxStore.getState().enqueue({ packageId: 2, packageCode: 'PKG-00002', amount: '50', grantId: null })
    await useOutboxStore.getState().flush()
    expect(useOutboxStore.getState().items).toHaveLength(0)
    expect(useOutboxStore.getState().failed).toHaveLength(1)
    expect(useOutboxStore.getState().failed[0].lastError).toContain('Not enough')
  })

  it('retry returns failed item to queue and flushes', async () => {
    mockedPost.mockRejectedValueOnce({ response: { status: 400, data: { detail: 'Nope' } } })
    mockedPost.mockResolvedValueOnce({ data: {} })
    useOutboxStore.getState().enqueue({ packageId: 3, packageCode: 'PKG-00003', amount: '1', grantId: null })
    await useOutboxStore.getState().flush()
    expect(useOutboxStore.getState().failed).toHaveLength(1)
    await useOutboxStore.getState().retryItem(useOutboxStore.getState().failed[0].id)
    expect(useOutboxStore.getState().failed).toHaveLength(0)
    expect(useOutboxStore.getState().items).toHaveLength(0)
    expect(mockedPost).toHaveBeenCalledTimes(2)
  })

  it('network error keeps item pending for auto-retry', async () => {
    mockedPost.mockRejectedValue(new Error('Network Error'))
    useOutboxStore.getState().enqueue({ packageId: 4, packageCode: 'PKG-00004', amount: '2', grantId: null })
    await useOutboxStore.getState().flush()
    expect(useOutboxStore.getState().items).toHaveLength(1)
    expect(useOutboxStore.getState().failed).toHaveLength(0)
  })
})