import { useState } from 'react'
import { Alert, Button, Stack, TextField, Typography } from '@mui/material'
import type { PackageInfo } from '../api/types'
import { api, errorDetail } from '../api/client'

interface Props {
  pkg: PackageInfo
  onDone?: () => void
}

export default function CorrectionPanel({ pkg, onDone }: Props) {
  const [newAmount, setNewAmount] = useState('')
  const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [severity, setSeverity] = useState<'success' | 'error'>('success')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api.post(`/packages/${pkg.id}/correction`, {
        new_amount: newAmount,
        reason: reason.trim(),
      })
      setSeverity('success')
      setMessage(`Corrected: ${pkg.current_amount ?? '—'} → ${data.current_amount ?? '—'} ${pkg.unit ?? ''}. Recorded in journal and audit.`)
      setNewAmount('')
      setReason('')
      onDone?.()
    } catch (err) {
      setSeverity('error')
      setMessage(errorDetail(err))
    } finally {
      setBusy(false)
    }
  }

  const valid = newAmount !== '' && Number(newAmount) >= 0 && reason.trim().length >= 3

  return (
    <Stack spacing={2}>
      <Alert severity="warning">
        Admin correction. The old value is never overwritten: a new <b>correction</b> journal row and an audit
        record with your reason are appended.
      </Alert>
      <Typography variant="body2" color="text.secondary">
        Current amount: <b>{pkg.current_amount ?? '—'} {pkg.unit}</b>
      </Typography>
      <TextField
        label={`New amount (${pkg.unit ?? 'units'})`}
        type="text"
        inputMode="decimal"
        value={newAmount}
        onChange={(e) => setNewAmount(e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.'))}
        fullWidth
      />
      <TextField
        label="Reason *"
        multiline
        minRows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        helperText="Required (min 3 characters). Stored in the audit log."
        fullWidth
      />
      <Button variant="contained" size="large" fullWidth disabled={!valid || busy} onClick={submit}>
        {busy ? 'Saving…' : 'Apply correction'}
      </Button>
      {message && <Alert severity={severity}>{message}</Alert>}
    </Stack>
  )
}