import { describe, expect, it } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

describe('ErrorBoundary', () => {
  it('renders the recovery state after a render failure', () => {
    expect(ErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true })
  })
})
