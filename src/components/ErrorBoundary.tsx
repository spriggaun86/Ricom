import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { failed: boolean }

// Last line of defence: without this, an unexpected render error leaves the user with a blank page.
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Wire a client error reporter in here (for example Sentry) when one is adopted.
    console.error('Ricom encountered an unexpected rendering error.')
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="fatal-screen" role="alert">
        <div className="fatal-card">
          <h1>Something went wrong</h1>
          <p>Ricom hit an unexpected error. Your saved account data is safe. Reloading usually fixes this.</p>
          <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Reload Ricom</button>
        </div>
      </div>
    )
  }
}
