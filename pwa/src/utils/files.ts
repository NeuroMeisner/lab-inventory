import { api, errorDetail } from '../api/client'

export type FileKind = 'pdf' | 'djvu' | 'docx' | 'xlsx' | 'text' | 'image' | 'other'

export function fileKind(mime: string, name = ''): FileKind {
  const m = (mime || '').toLowerCase()
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf'
  if (m.includes('djvu') || ext === 'djvu' || ext === 'djv') return 'djvu'
  if (m.includes('wordprocessingml') || ext === 'docx') return 'docx'
  if (m.includes('spreadsheetml') || ext === 'xlsx') return 'xlsx'
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('text/') || ext === 'md' || ext === 'txt') return 'text'
  return 'other'
}

export const canPreview = (k: FileKind) => k === 'pdf' || k === 'image' || k === 'text'

export const KIND_LABEL: Record<FileKind, string> = {
  pdf: 'PDF', djvu: 'DJVU', docx: 'DOCX', xlsx: 'XLSX', text: 'TEXT', image: 'IMAGE', other: 'FILE',
}

export const KIND_COLOR: Record<FileKind, string> = {
  pdf: '#c62828', djvu: '#ef6c00', docx: '#1565c0', xlsx: '#2e7d32',
  text: '#455a64', image: '#6a1b9a', other: '#546e7a',
}

export function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export async function fetchDocumentBlob(id: number, download = false): Promise<Blob> {
  const { data } = await api.get(`/library/documents/${id}/file`, {
    params: download ? { download: 1 } : undefined,
    responseType: 'blob',
  })
  return data as Blob
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** При responseType=blob тело ошибки тоже приходит Blob — достаём detail. */
export async function fileErrorDetail(err: unknown): Promise<string> {
  const data = (err as { response?: { data?: unknown } })?.response?.data
  if (data instanceof Blob) {
    try {
      const parsed = JSON.parse(await data.text())
      if (parsed?.detail) return String(parsed.detail)
    } catch { /* не JSON */ }
  }
  return errorDetail(err)
}