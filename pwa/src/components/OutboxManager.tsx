import {
  Alert, Button, Dialog, DialogContent, DialogTitle, IconButton,
  List, ListItem, ListItemText, Stack, Typography,
} from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import RefreshIcon from '@mui/icons-material/Refresh'
import DeleteIcon from '@mui/icons-material/Delete'
import { useOutboxStore } from '../store/outbox'

interface Props {
  open: boolean
  onClose: () => void
}

export default function OutboxManager({ open, onClose }: Props) {
  const items = useOutboxStore((s) => s.items)
  const failed = useOutboxStore((s) => s.failed)
  const retryItem = useOutboxStore((s) => s.retryItem)
  const retryAll = useOutboxStore((s) => s.retryAll)
  const removeItem = useOutboxStore((s) => s.removeItem)
  const flush = useOutboxStore((s) => s.flush)

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        Offline queue
        <IconButton onClick={onClose} size="small" aria-label="close"><CloseIcon /></IconButton>
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          {items.length === 0 && failed.length === 0 && (
            <Typography variant="body2" color="text.secondary">Queue is empty.</Typography>
          )}

          {items.length > 0 && (
            <>
              <Typography fontWeight={700}>Waiting to send ({items.length})</Typography>
              <List dense>
                {items.map((i) => (
                  <ListItem
                    key={i.id}
                    secondaryAction={
                      <IconButton edge="end" onClick={() => removeItem(i.id)} aria-label="delete">
                        <DeleteIcon />
                      </IconButton>
                    }
                  >
                    <ListItemText
                      primary={`${i.packageCode}${i.amount ? ` · ${i.amount}` : ''}`}
                      secondary={i.lastError ? `last error: ${i.lastError}` : 'will send automatically'}
                    />
                  </ListItem>
                ))}
              </List>
              <Button variant="outlined" onClick={() => flush()}>Send now</Button>
            </>
          )}

          {failed.length > 0 && (
            <>
              <Typography fontWeight={700}>Failed ({failed.length})</Typography>
              <Alert severity="warning">
                These were rejected by the server. Fix the cause (e.g. stock or package state), then retry or delete.
              </Alert>
              <List dense>
                {failed.map((i) => (
                  <ListItem
                    key={i.id}
                    secondaryAction={
                      <>
                        <IconButton onClick={() => retryItem(i.id)} aria-label="retry">
                          <RefreshIcon />
                        </IconButton>
                        <IconButton edge="end" onClick={() => removeItem(i.id)} aria-label="delete">
                          <DeleteIcon />
                        </IconButton>
                      </>
                    }
                  >
                    <ListItemText
                      primary={`${i.packageCode}${i.amount ? ` · ${i.amount}` : ''}`}
                      secondary={i.lastError ?? 'rejected'}
                    />
                  </ListItem>
                ))}
              </List>
              <Button variant="contained" startIcon={<RefreshIcon />} onClick={() => retryAll()}>
                Retry all
              </Button>
            </>
          )}
        </Stack>
      </DialogContent>
    </Dialog>
  )
}