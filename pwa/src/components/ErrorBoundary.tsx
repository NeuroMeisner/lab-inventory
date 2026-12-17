import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material'
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded'
import BugReportRoundedIcon from '@mui/icons-material/BugReportRounded'

interface Props { children: ReactNode }
interface State { error: Error | null; info: string | null }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, info: null }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ info: info.componentStack ?? null })
    console.error('UI render error:', error, info.componentStack)
  }

  private retry = () => this.setState({ error: null, info: null })

  render() {
    const { error, info } = this.state
    if (!error) return this.props.children

    return (
      <Box sx={{ minHeight: '70vh', display: 'grid', placeItems: 'center', p: 2 }}>
        <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, maxWidth: 620, width: '100%' }}>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1.5} alignItems="center">
              <BugReportRoundedIcon color="error" />
              <Typography variant="h6" fontWeight={800}>This screen failed to render</Typography>
            </Stack>

            <Alert severity="error">
              {error.message || 'Unknown rendering error'}
            </Alert>

            <Typography variant="body2" color="text.secondary">
              Your data is safe — nothing was sent or changed. Try again, or reload the app.
              If it repeats, send the text below to the administrator.
            </Typography>

            {info && (
              <Box
                component="pre"
                sx={{
                  m: 0, p: 1.5, maxHeight: 200, overflow: 'auto', fontSize: 12, lineHeight: 1.5,
                  bgcolor: 'action.hover', borderRadius: 2, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  '&::-webkit-scrollbar': { width: 10 },
                  '&::-webkit-scrollbar-track': { bgcolor: 'rgba(21,101,192,0.06)' },
                  '&::-webkit-scrollbar-thumb': {
                    bgcolor: 'rgba(21,101,192,0.4)', borderRadius: 8,
                    border: '2px solid transparent', backgroundClip: 'content-box',
                  },
                }}
              >
                {info}
              </Box>
            )}

            <Stack direction="row" spacing={1}>
              <Button variant="contained" onClick={this.retry}>Try again</Button>
              <Button
                variant="outlined" startIcon={<RefreshRoundedIcon />}
                onClick={() => window.location.reload()}
              >
                Reload app
              </Button>
            </Stack>
          </Stack>
        </Paper>
      </Box>
    )
  }
}