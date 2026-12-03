import { Alert, Button } from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'

interface Props {
  savedAt: number | null
  onRefresh: () => void
}

export default function StaleDataAlert({ savedAt, onRefresh }: Props) {
  return (
    <Alert
      severity="warning"
      action={
        <Button color="inherit" size="small" startIcon={<RefreshIcon />} onClick={onRefresh}>
          Refresh
        </Button>
      }
    >
      Offline — data as of {savedAt ? new Date(savedAt).toLocaleString() : 'earlier'}.
      Will update automatically when connection returns.
    </Alert>
  )
}