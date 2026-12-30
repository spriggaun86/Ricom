export type DigitFrequency = {
  digit: number
  count: number
  percentage: number
  expectedCount: number
  deviationFromBaseline: number
  trailingStreak: number
}
export type LastDigitAnalysis = {
  sampleSize: number
  decimals: number
  digits: DigitFrequency[]
  mostObserved: number | null
  leastObserved: number | null
  latestDigit: number | null
  generatedAt: string
}
/** Extract the final displayed decimal digit from a Deriv quote. */
export function getLastDigit(quote: number, decimals: number): number | null {
  if (!Number.isFinite(quote)) return null
  const precision = Math.max(0, Math.min(10, Math.trunc(decimals)))
  const rendered = Math.abs(quote).toFixed(precision)
  const digits = rendered.replace(/\D/g, '')
  const last = digits[digits.length - 1]
  return last === undefined ? null : Number(last)
}
/** Descriptive frequency statistics only, never a next-tick probability estimate. */
export function analyzeLastDigits(quotes: number[], decimals: number, windowSize = 120): LastDigitAnalysis {
  const safeWindow = Math.max(1, Math.min(5000, Math.trunc(windowSize) || 120))
  const sample = quotes.filter(Number.isFinite).slice(-safeWindow)
  const sequence = sample.map(quote => getLastDigit(quote, decimals)).filter((digit): digit is number => digit !== null)
  const counts = Array.from({ length: 10 }, (_, digit) => sequence.filter(value => value === digit).length)
  const expectedCount = sequence.length / 10
  const digits = counts.map((count, digit): DigitFrequency => {
    let trailingStreak = 0
    for (let index = sequence.length - 1; index >= 0 && sequence[index] === digit; index -= 1) trailingStreak += 1
    const percentage = sequence.length ? count / sequence.length * 100 : 0
    return { digit, count, percentage, expectedCount, deviationFromBaseline: percentage - 10, trailingStreak }
  })
  const ordered = [...digits].sort((a, b) => b.count - a.count || a.digit - b.digit)
  return {
    sampleSize: sequence.length,
    decimals: Math.max(0, Math.min(10, Math.trunc(decimals))),
    digits,
    mostObserved: sequence.length ? ordered[0].digit : null,
    leastObserved: sequence.length ? [...digits].sort((a, b) => a.count - b.count || a.digit - b.digit)[0].digit : null,
    latestDigit: sequence.length ? sequence[sequence.length - 1] : null,
    generatedAt: new Date().toISOString(),
  }
}
