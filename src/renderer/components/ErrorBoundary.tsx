import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[shellsight] uncaught render error', error, info)
  }

  private reload = (): void => {
    this.setState({ error: null })
    location.reload()
  }

  private dismiss = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="error-boundary">
        <div className="error-boundary-card">
          <h1>Something broke</h1>
          <p className="muted">
            ShellSight hit an unexpected error. Your sessions are safe — they live
            in the underlying CLI's session files, not in ShellSight.
          </p>
          <pre className="error-boundary-stack">
            {error.message}
            {error.stack ? `\n\n${error.stack}` : ''}
          </pre>
          <div className="error-boundary-actions">
            <button onClick={this.dismiss}>Dismiss</button>
            <button className="btn-primary" onClick={this.reload}>
              Reload
            </button>
          </div>
        </div>
      </div>
    )
  }
}
