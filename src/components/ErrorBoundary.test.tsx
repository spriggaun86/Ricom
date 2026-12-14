import { describe, expect, it } from 'vitest'
import ErrorBoundary from './ErrorBoundary'

describe('ErrorBoundary', () => {
  it('switches to the recovery state after a render error', () => {
    expect(ErrorBoundary.getDerivedStateFromError(new Error('render failed'))).toEqual({ hasError: true })
  })
})
