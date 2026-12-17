import { api } from '../api/client'
import type { LibraryCategory, LibraryDocument } from '../api/types'

const DB_NAME = 'lab-library-offline'
const DB_VERSION = 1
const FILES = 'files'
const META = 'meta'
const SNAPSHOT_KEY = 'library-snapshot'

export interface OfflineEntry {
  id: number
  doc: LibraryDocument
  size: number
  savedAt: number
}

interface StoredRecord extends OfflineEntry {
  blob: Blob
}

export interface LibrarySnapshot {
  categories: LibraryCategory[]
  documents: LibraryDocument[]
  savedAt: number
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'key' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
  return dbPromise
}

export async function downloadForOffline(
  doc: LibraryDocument,
  onProgress?: (percent: number) => void,
): Promise<Blob> {
  const { data } = await api.get(`/library/documents/${doc.id}/file`, {
    params: { download: 1 },
    responseType: 'blob',
    onDownloadProgress: (e) => {
      const total = e.total ?? doc.size_bytes
      if (onProgress && total) onProgress(Math.min(99, Math.round((e.loaded / total) * 100)))
    },
  })
  return data as Blob
}

export async function putOffline(doc: LibraryDocument, blob: Blob): Promise<void> {
  const db = await openDb()
  if (!db) throw new Error('Offline storage is unavailable in this browser')
  const record: StoredRecord = { id: doc.id, doc, size: blob.size, savedAt: Date.now(), blob }
  await new Promise<void>((resolve, reject) => {
    const t = db.transaction(FILES, 'readwrite')
    t.objectStore(FILES).put(record)
    t.oncomplete = () => resolve()
    t.onerror = () => reject(new Error('Failed to write the offline copy'))
    t.onabort = () => reject(new Error('Not enough device storage. Remove some offline copies first.'))
  })
}

export async function saveOfflineCopy(
  doc: LibraryDocument,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const blob = await downloadForOffline(doc, onProgress)
  await putOffline(doc, blob)
}

export async function getOfflineBlob(id: number): Promise<Blob | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    const req = db.transaction(FILES, 'readonly').objectStore(FILES).get(id)
    req.onsuccess = () => resolve(((req.result as StoredRecord | undefined)?.blob) ?? null)
    req.onerror = () => resolve(null)
  })
}

export async function listOffline(): Promise<OfflineEntry[]> {
  const db = await openDb()
  if (!db) return []
  return new Promise((resolve) => {
    const out: OfflineEntry[] = []
    const req = db.transaction(FILES, 'readonly').objectStore(FILES).openCursor()
    req.onsuccess = () => {
      const cursor = req.result
      if (!cursor) {
        resolve(out.sort((a, b) => a.doc.title.localeCompare(b.doc.title)))
        return
      }
      const v = cursor.value as StoredRecord
      out.push({ id: v.id, doc: v.doc, size: v.size, savedAt: v.savedAt })
      cursor.continue()
    }
    req.onerror = () => resolve(out)
  })
}

export async function removeOffline(id: number): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    const t = db.transaction(FILES, 'readwrite')
    t.objectStore(FILES).delete(id)
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

export async function clearOffline(): Promise<void> {
  const db = await openDb()
  if (!db) return
  await new Promise<void>((resolve) => {
    const t = db.transaction(FILES, 'readwrite')
    t.objectStore(FILES).clear()
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

export async function saveSnapshot(
  categories: LibraryCategory[],
  documents: LibraryDocument[],
): Promise<void> {
  const db = await openDb()
  if (!db) return
  const payload: LibrarySnapshot = { categories, documents, savedAt: Date.now() }
  await new Promise<void>((resolve) => {
    const t = db.transaction(META, 'readwrite')
    t.objectStore(META).put({ key: SNAPSHOT_KEY, ...payload })
    t.oncomplete = () => resolve()
    t.onerror = () => resolve()
    t.onabort = () => resolve()
  })
}

export async function readSnapshot(): Promise<LibrarySnapshot | null> {
  const db = await openDb()
  if (!db) return null
  return new Promise((resolve) => {
    const req = db.transaction(META, 'readonly').objectStore(META).get(SNAPSHOT_KEY)
    req.onsuccess = () => {
      const r = req.result as (LibrarySnapshot & { key: string }) | undefined
      resolve(r ? { categories: r.categories ?? [], documents: r.documents ?? [], savedAt: r.savedAt } : null)
    }
    req.onerror = () => resolve(null)
  })
}