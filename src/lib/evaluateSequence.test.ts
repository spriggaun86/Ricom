import { describe, expect, it } from 'vitest'
import { evaluateSequence } from './evaluateSequence'

describe('evaluateSequence', () => {
  it('detects a rise signal when all latest directional moves rise', () => {
    expect(evaluateSequence('1, 2, 3, 4', 3, 1, 'rise', 100)).toMatchObject({ percent: 100, directionalMoves: 3, signal: true })
  })
  it('detects a fall signal when all latest directional moves fall', () => {
    expect(evaluateSequence('4 3 2 1', 3, 1, 'fall', 100)).toMatchObject({ percent: 100, directionalMoves: 3, signal: true })
  })
  it('ignores unchanged values when calculating directional percentage', () => {
    expect(evaluateSequence('1, 1, 2, 2, 3', 4, 1, 'rise', 100)).toMatchObject({ percent: 100, directionalMoves: 2, signal: true })
  })
  it('returns a clear error for non-numeric values', () => {
    expect(evaluateSequence('1, two, 3', 2, 1, 'rise', 50)).toMatchObject({ error: 'Use valid numbers separated by commas or spaces.' })
  })
  it('rejects sequences longer than 5,000 values', () => {
    expect(evaluateSequence(Array(5001).fill(1).join(','), 2, 1, 'rise', 50)).toMatchObject({ error: 'A test sequence can contain at most 5,000 values.' })
  })
  it('requires enough values for the observation window', () => {
    expect(evaluateSequence('1, 2', 2, 1, 'rise', 50)).toMatchObject({ error: 'Enter at least 3 tick values for this observation window.' })
  })
  it('rejects a flat observation window', () => {
    expect(evaluateSequence('5, 5, 5', 2, 1, 'rise', 50)).toMatchObject({ error: 'The selected observation window contains no upward or downward movement.' })
  })
  it('rejects invalid strategy settings', () => {
    expect(evaluateSequence('1, 2, 3', 1, 1, 'rise', 50)).toMatchObject({ error: expect.any(String) })
    expect(evaluateSequence('1, 2, 3', 2, 0, 'rise', 50)).toMatchObject({ error: expect.any(String) })
    expect(evaluateSequence('1, 2, 3', 2, 1, 'rise', 101)).toMatchObject({ error: expect.any(String) })
  })
  it('counts historical follow-through only when a future value exists', () => {
    expect(evaluateSequence('1, 2, 3, 4, 5, 6', 2, 2, 'rise', 100)).toMatchObject({ evaluatedSignals: 2, resolvedSignals: 2, favorableSignals: 2 })
  })
  it('does not count an unchanged future value as favorable', () => {
    expect(evaluateSequence('1, 2, 3, 3', 2, 1, 'rise', 100)).toMatchObject({ evaluatedSignals: 1, resolvedSignals: 1, favorableSignals: 0 })
  })
})
