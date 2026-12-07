export type StrategyDirection = 'rise' | 'fall'

export type SequenceEvaluation = {
  percent: number
  directionalMoves: number
  signal: boolean
  evaluatedSignals: number
  resolvedSignals: number
  favorableSignals: number
}

export type SequenceEvaluationResult = SequenceEvaluation | { error: string }

export function evaluateSequence(
  raw: string,
  windowSize: number,
  duration: number,
  direction: StrategyDirection,
  threshold: number,
): SequenceEvaluationResult {
  if (!Number.isInteger(windowSize) || windowSize < 2 || windowSize > 500) {
    return { error: 'Observation window must be a whole number from 2 to 500.' }
  }
  if (!Number.isInteger(duration) || duration < 1 || duration > 500) {
    return { error: 'Duration must be a whole number from 1 to 500 ticks.' }
  }
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 100) {
    return { error: 'Threshold must be a whole number from 1% to 100%.' }
  }
  if (direction !== 'rise' && direction !== 'fall') {
    return { error: 'Choose either Rise or Fall as the direction.' }
  }

  const values = raw.split(/[，,\s]+/).filter(Boolean).map(Number)
  if (!values.length || values.some(value => !Number.isFinite(value))) {
    return { error: 'Use valid numbers separated by commas or spaces.' }
  }
  if (values.length > 5000) {
    return { error: 'A test sequence can contain at most 5,000 values.' }
  }
  if (values.length < windowSize + 1) {
    return { error: 'Enter at least ' + (windowSize + 1) + ' tick values for this observation window.' }
  }

  const matchesDirection = (delta: number) =>
    direction === 'rise' ? delta > 0 : delta < 0

  const recent = values.slice(-(windowSize + 1))
  let directionalMoves = 0
  let matchingMoves = 0
  for (let index = 1; index < recent.length; index++) {
    const delta = recent[index] - recent[index - 1]
    if (delta === 0) continue
    directionalMoves++
    if (matchesDirection(delta)) matchingMoves++
  }
  if (!directionalMoves) {
    return { error: 'The selected observation window contains no upward or downward movement.' }
  }

  const percent = Math.round(matchingMoves / directionalMoves * 100)
  let evaluatedSignals = 0
  let resolvedSignals = 0
  let favorableSignals = 0

  for (let index = windowSize; index + duration < values.length; index++) {
    const window = values.slice(index - windowSize, index + 1)
    let moves = 0
    let matches = 0
    for (let move = 1; move < window.length; move++) {
      const delta = window[move] - window[move - 1]
      if (delta === 0) continue
      moves++
      if (matchesDirection(delta)) matches++
    }
    if (!moves || matches / moves * 100 < threshold) continue

    evaluatedSignals++
    resolvedSignals++
    const exitDelta = values[index + duration] - values[index]
    if (matchesDirection(exitDelta)) favorableSignals++
  }

  return {
    percent,
    directionalMoves,
    signal: percent >= threshold,
    evaluatedSignals,
    resolvedSignals,
    favorableSignals,
  }
}
