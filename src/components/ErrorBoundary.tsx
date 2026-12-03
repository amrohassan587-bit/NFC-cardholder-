import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/**
 * Catches render errors anywhere below it and shows a recovery screen instead
 * of a blank app. Prevents a single broken component from taking the whole
 * wallet down.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep the failure visible in the console for debugging on-device.
    // eslint-disable-next-line no-console
    console.error('UI crashed:', error, info.componentStack)
  }

  private reset = () => this.setState({ error: null })

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            textAlign: 'center',
            background: '#0f1115',
            color: '#e8eaed',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 500 }}>Something went wrong</h1>
          <p style={{ margin: 0, color: '#9aa0a6', fontSize: 13, maxWidth: 320, lineHeight: 1.5 }}>
            The app hit an unexpected error. Your saved data is still on this device.
          </p>
          <button
            type="button"
            onClick={this.reset}
            style={{
              marginTop: 8,
              padding: '12px 20px',
              borderRadius: 999,
              border: 'none',
              background: '#4285f4',
              color: '#fff',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
