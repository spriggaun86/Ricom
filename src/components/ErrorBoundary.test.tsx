import { describe, expect, it } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

describe('ErrorBoundary', () => {
  it('renders the recovery state after a render failure', () => {
    expect(ErrorBoundary.getDerivedStateFromError(new Error('render failed'))).toEqual({ failed: true })
  })
})
