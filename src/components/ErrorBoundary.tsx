import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = { children: ReactNode }
type State = { hasError: boolean }

export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false }

  static getDerivedStateFromError(): State {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep diagnostics local; do not send user data or credentials to third parties.
    console.error('Ricom UI boundary caught an error', error, info.componentStack)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="fatal-error" role="alert" aria-live="assertive">
          <div className="fatal-error-card">
            <span className="fatal-error-mark" aria-hidden="true">R</span>
            <p className="eyebrow">RICOM RECOVERY</p>
            <h1>Something went wrong</h1>
            <p>Your workspace could not finish rendering. Refresh the page to safely restart the interface.</p>
            <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
              Refresh Ricom
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}
