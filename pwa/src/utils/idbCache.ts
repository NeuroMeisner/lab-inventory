const DB_NAME = 'lab-inventory-cache'
const STORE = 'kv'
export const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 часа

interface Entry {
  key: string
  value: unknown
  savedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null
const memory = new Map<string, Entry>() // fallback для тестов и старых браузеров

function openDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'key' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    })
  }
  return dbPromise
}

export async function cacheSet(key: string, value: unknown): Promise<void> {
  const entry: Entry = { key, value, savedAt: Date.now() }
  const db = await openDB()
  if (!db) {
    memory.set(key, entry)
    return
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(entry)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}

export async function cacheGet<T>(
  key: string,
  ttlMs: number = CACHE_TTL_MS,
): Promise<{ value: T; savedAt: number } | null> {
  const db = await openDB()
  let entry: Entry | undefined
  if (db) {
    entry = await new Promise<Entry | undefined>((resolve) => {
      const tx = db.transaction(STORE, 'readonly')
      const req = tx.objectStore(STORE).get(key)
      req.onsuccess = () => resolve(req.result as Entry | undefined)
      req.onerror = () => resolve(undefined)
    })
  } else {
    entry = memory.get(key)
  }
  if (!entry) return null
  if (Date.now() - entry.savedAt > ttlMs) {
    await cacheDelete(key)
    return null
  }
  return { value: entry.value as T, savedAt: entry.savedAt }
}

export async function cacheDelete(key: string): Promise<void> {
  const db = await openDB()
  if (!db) {
    memory.delete(key)
    return
  }
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => resolve()
  })
}