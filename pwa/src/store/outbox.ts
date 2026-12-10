import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { api } from '../api/client'

export interface OutboxItem {
  id: string // idempotency key (UUID) — защищает от дублей при досылке
  packageId: number
  packageCode: string
  amount: string | null
  grantId: number | null
  createdAt: string
  attempts: number
  lastError: string | null
}

interface OutboxState {
  items: OutboxItem[] // ждут отправки, досылаются автоматически
  failed: OutboxItem[] // отклонены сервером — нужен ручной повтор
  lastError: string | null
  enqueue: (item: { packageId: number; packageCode: string; amount: string | null; grantId: number | null }) => void
  flush: () => Promise<void>
  retryItem: (id: string) => Promise<void>
  retryAll: () => Promise<void>
  removeItem: (id: string) => void
}

const genKey = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

const isOnline = (): boolean => (typeof navigator === 'undefined' ? true : navigator.onLine)

let flushing = false
let timerStarted = false

export const useOutboxStore = create<OutboxState>()(
  persist(
    (set, get) => ({
      items: [],
      failed: [],
      lastError: null,

      enqueue: (item) =>
        set((s) => ({
          items: [
            ...s.items,
            { ...item, id: genKey(), createdAt: new Date().toISOString(), attempts: 0, lastError: null },
          ],
        })),

      flush: async () => {
        if (flushing) return
        const pending = get().items
        if (pending.length === 0) return
        flushing = true
        const stillPending: OutboxItem[] = []
        const failedNow: OutboxItem[] = []
        for (const item of pending) {
          try {
            await api.post(`/packages/${item.packageId}/write-off`, {
              amount: item.amount,
              grant_id: item.grantId,
              comment: null,
              idempotency_key: item.id,
            })
            // успех — элемент удаляется из очереди
          } catch (err: any) {
            const status = err?.response?.status
            const detail = err?.response?.data?.detail
            if (status && status >= 400 && status < 500) {
              // Сервер осознанно отклонил: в историю неудач для ручного повтора
              failedNow.push({
                ...item,
                attempts: item.attempts + 1,
                lastError: typeof detail === 'string' ? detail : `HTTP ${status}`,
              })
            } else {
              // Сеть/5xx: оставляем в очереди, таймер дошлёт сам
              stillPending.push({
                ...item,
                attempts: item.attempts + 1,
                lastError: err?.message ?? 'network error',
              })
            }
          }
        }
        set((s) => ({
          items: stillPending,
          failed: [...failedNow, ...s.failed],
          lastError: failedNow.length ? failedNow[0].lastError : s.lastError,
        }))
        flushing = false
      },

      retryItem: async (id) => {
        const item = get().failed.find((f) => f.id === id)
        if (!item) return
        set((s) => ({
          failed: s.failed.filter((f) => f.id !== id),
          items: [...s.items, { ...item, lastError: null }],
        }))
        await get().flush()
      },

      retryAll: async () => {
        const retrying = get().failed
        if (!retrying.length) return
        set((s) => ({
          failed: [],
          items: [...s.items, ...retrying.map((r) => ({ ...r, lastError: null }))],
        }))
        await get().flush()
      },

      removeItem: (id) =>
        set((s) => ({
          items: s.items.filter((i) => i.id !== id),
          failed: s.failed.filter((i) => i.id !== id),
        })),
    }),
    {
      name: 'lab-outbox',
      version: 2,
      migrate: (persisted: any) => {
        // Нормализация старых элементов очереди (до идемпотентности)
        const st = persisted?.state ?? persisted ?? {}
        const norm = (arr: any[]): OutboxItem[] =>
          (arr ?? []).map((it: any) => ({
            id: it.id ?? genKey(),
            packageId: it.packageId,
            packageCode: it.packageCode ?? `PKG-${String(it.packageId).padStart(5, '0')}`,
            amount: it.amount ?? null,
            grantId: it.grantId ?? null,
            createdAt: it.createdAt ?? new Date().toISOString(),
            attempts: it.attempts ?? 0,
            lastError: it.lastError ?? null,
          }))
        return { ...st, items: norm(st.items), failed: norm(st.failed), lastError: st.lastError ?? null }
      },
    },
  ),
)

/** Таймер периодической досылки + реакция на появление сети. Вызывать один раз. */
export function startOutboxTimer(intervalMs = 45000) {
  if (timerStarted || typeof window === 'undefined') return
  timerStarted = true
  const flush = () => useOutboxStore.getState().flush()
  window.addEventListener('online', flush)
  window.setInterval(flush, intervalMs)
  flush()
}