import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportCrash } from '../utils/crashGuard'

interface Props { children: ReactNode }
interface State { failed: boolean }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI render error:', error, info.componentStack)
    reportCrash(
      'This screen failed to render',
      [error.message, error.stack ?? '', info.componentStack ?? ''].filter(Boolean).join('\n\n'),
    )
  }

  render() {
    if (this.state.failed) return null
    return this.props.children
  }
}