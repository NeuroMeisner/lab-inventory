import { useEffect, useMemo, useState } from 'react'
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material'
import PrintIcon from '@mui/icons-material/Print'
import { LabelFrame, furnitureTypeLabel, useLocationLabel } from './LocationLabel'
import { printHtml } from '../utils/printLabel'

export interface LabelTarget {
  code: string
  kind: 'furniture' | 'shelf'
  shelfCount?: number
  note?: string | null
}

export function targetsForLocation(code: string, shelfCount: number, note?: string | null): LabelTarget[] {
  const out: LabelTarget[] = [{ code, kind: 'furniture', shelfCount, note }]
  for (let i = 1; i <= shelfCount; i += 1) {
    const s = String(i).padStart(2, '0')
    out.push({ code: `${code}-${s}`, kind: 'shelf' })
  }
  out.push({ code: `${code}-00`, kind: 'shelf' })
  return out
}

const optionLabel = (t: LabelTarget) =>
  t.kind === 'furniture'
    ? `${t.code} · ${furnitureTypeLabel(t.code)} (whole unit)`
    : t.code.endsWith('-00')
      ? `${t.code} · Floor / under furniture`
      : `${t.code} · Shelf ${t.code.split('-')[2]}`

export default function LocationLabelDialog({
  open, onClose, targets, initialCode,
}: {
  open: boolean
  onClose: () => void
  targets: LabelTarget[]
  initialCode?: string
}) {
  const [code, setCode] = useState(initialCode ?? targets[0]?.code ?? '')

  useEffect(() => {
    if (open) setCode(initialCode ?? targets[0]?.code ?? '')
  }, [open, initialCode, targets])

  const target = useMemo(() => targets.find((t) => t.code === code) ?? targets[0], [targets, code])
  const { ready, body, doc } = useLocationLabel(
    target?.code ?? '', target?.shelfCount, target?.note,
  )

  if (!target) return null

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <PrintIcon fontSize="small" /> Print address label
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            fullWidth select size="small" label="Address"
            value={target.code}
            onChange={(e) => setCode(e.target.value)}
          >
            {targets.map((t) => (
              <MenuItem key={t.code} value={t.code}>{optionLabel(t)}</MenuItem>
            ))}
          </TextField>

          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <LabelFrame body={body} />
          </Box>

          <Typography variant="caption" color="text.secondary" align="center">
            Thermal label 62 mm · QR content <b>LOC:{target.code}</b>
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" startIcon={<PrintIcon />} disabled={!ready} onClick={() => printHtml(doc)}>
          Print
        </Button>
      </DialogActions>
    </Dialog>
  )
}