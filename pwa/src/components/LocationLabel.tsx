import { useEffect, useMemo, useState } from 'react'
import { Box } from '@mui/material'
import QRCode from 'qrcode'

const FURNITURE_TYPES: Record<string, string> = {
  C: 'Cabinet', R: 'Rack', T: 'Table', D: 'Drawer', F: 'Fume hood',
  RF: 'Fridge', FZ: 'Freezer', B: 'Bin', A: 'Shelving unit',
}

const letters = (s: string) => s.replace(/[0-9]/g, '')
export const furnitureTypeOf = (code: string) => letters(code.split('-')[1] ?? '')
export const furnitureTypeLabel = (code: string) =>
  FURNITURE_TYPES[furnitureTypeOf(code)] ?? 'Furniture'

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

export const LABEL_CSS = `
<style>
.lbl{width:62mm;box-sizing:border-box;background:#fff;color:#0b1220;padding:3mm;border:0.3mm solid #0b1220;border-radius:1.5mm;font-family:"Helvetica Neue",Arial,sans-serif}
.lbl__brand{font-size:2.4mm;letter-spacing:.35mm;text-transform:uppercase;font-weight:700;color:#1565c0;text-align:center;margin-bottom:1.5mm}
.lbl__qr{display:block;width:55mm;height:55mm;margin:0 auto}
.lbl__ph{width:55mm;height:55mm;margin:0 auto;display:flex;align-items:center;justify-content:center;font-size:3mm;color:#94a3b8;border:0.3mm dashed #cbd5e1;border-radius:1mm}
.lbl__addr{margin-top:2mm;text-align:center;font-family:"SFMono-Regular",Consolas,monospace;font-size:5.2mm;font-weight:800;letter-spacing:.2mm;word-break:break-all}
.lbl__kind{margin-top:1mm;text-align:center;font-size:2.8mm;font-weight:700;color:#00695c}
.lbl__legend{margin-top:1.5mm;text-align:center;font-size:2.6mm;color:#334155;line-height:1.35}
.lbl__note{margin-top:1mm;text-align:center;font-size:2.4mm;color:#64748b;line-height:1.3}
</style>`

export interface LabelOptions {
  address: string
  qr: string | null
  shelfCount?: number
  note?: string | null
}

export function buildLabelBody({ address, qr, shelfCount, note }: LabelOptions): string {
  const parts = address.split('-')
  const isFurniture = parts.length === 2
  const type = furnitureTypeOf(address)
  const topDown = type === 'RF' || type === 'FZ'

  const kind = isFurniture
    ? furnitureTypeLabel(address)
    : parts.length >= 3
      ? `Shelf ${parts[2]}${parts[3] ? ` · section ${parts[3]}` : ''}`
      : 'Room'

  const legend = isFurniture && shelfCount && shelfCount > 0
    ? `Shelves 01–${String(shelfCount).padStart(2, '0')} · 01 = ${topDown ? 'TOP' : 'BOTTOM'}${topDown ? ' (counted downwards)' : ' (counted upwards)'}`
    : ''

  return `<div class="lbl">
  <div class="lbl__brand">Lab Inventory · Storage address</div>
  ${qr ? `<img class="lbl__qr" src="${qr}" alt="QR ${esc(address)}" />` : '<div class="lbl__ph">generating QR…</div>'}
  <div class="lbl__addr">${esc(address)}</div>
  <div class="lbl__kind">${esc(kind)}</div>
  ${legend ? `<div class="lbl__legend">${esc(legend)}</div>` : ''}
  ${note ? `<div class="lbl__note">${esc(note)}</div>` : ''}
</div>`
}

export function buildLabelDoc(body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8" /><title>Address label</title>
<style>@page{size:62mm auto;margin:0}html,body{margin:0;padding:0;background:#fff}</style>
${LABEL_CSS}</head><body>${body}</body></html>`
}

export function useLocationLabel(address: string, shelfCount?: number, note?: string | null) {
  const [qr, setQr] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    setQr(null)
    QRCode.toDataURL(`LOC:${address}`, { margin: 1, width: 512, errorCorrectionLevel: 'M' })
      .then((url) => { if (alive) setQr(url) })
      .catch(() => { if (alive) setQr(null) })
    return () => { alive = false }
  }, [address])

  const body = useMemo(
    () => buildLabelBody({ address, qr, shelfCount, note }),
    [address, qr, shelfCount, note],
  )

  return { ready: !!qr, body, doc: useMemo(() => buildLabelDoc(body), [body]) }
}

export function LabelFrame({ body }: { body: string }) {
  return (
    <Box
      sx={{
        display: 'inline-block',
        p: 1,
        bgcolor: '#eef2f7',
        borderRadius: 1,
        boxShadow: 'inset 0 0 0 1px rgba(11,18,32,.08)',
      }}
      dangerouslySetInnerHTML={{ __html: LABEL_CSS + body }}
    />
  )
}

export function LocationLabelPreview({
  address, shelfCount, note,
}: { address: string; shelfCount?: number; note?: string | null }) {
  const { body } = useLocationLabel(address, shelfCount, note)
  return <LabelFrame body={body} />
}