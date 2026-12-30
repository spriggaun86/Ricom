import { describe, expect, it } from 'vitest'
import { analyzeLastDigits, getLastDigit } from './lastDigitAnalyzer'
describe('getLastDigit', () => {
  it('uses the final displayed decimal place', () => {
    expect(getLastDigit(123.456, 3)).toBe(6)
    expect(getLastDigit(123.45, 2)).toBe(5)
  })
  it('preserves trailing zeroes at the market precision', () => {
    expect(getLastDigit(123.4, 2)).toBe(0)
  })
  it('supports zero-decimal quotes and rejects non-finite values', () => {
    expect(getLastDigit(128, 0)).toBe(8)
    expect(getLastDigit(Number.NaN, 2)).toBeNull()
  })
})
describe('analyzeLastDigits', () => {
  it('counts all ten digits and reports descriptive baseline deviation', () => {
    const result = analyzeLastDigits([1.1,1.2,1.3,1.4,1.5,1.6,1.7,1.8,1.9,1.0], 1, 10)
    expect(result.sampleSize).toBe(10)
    expect(result.digits.map(item => item.count)).toEqual([1,1,1,1,1,1,1,1,1,1])
    expect(result.mostObserved).toBe(0)
    expect(result.leastObserved).toBe(0)
    expect(result.digits[0].percentage).toBe(10)
    expect(result.digits[0].deviationFromBaseline).toBe(0)
  })
  it('limits the analysis to the selected trailing window', () => {
    const result = analyzeLastDigits([1.1,1.2,1.3,1.8], 1, 2)
    expect(result.sampleSize).toBe(2)
    expect(result.digits[2].count).toBe(0)
    expect(result.digits[8].count).toBe(1)
  })
  it('reports the current trailing streak without predicting the next digit', () => {
    const result = analyzeLastDigits([2.6,1.6,3.6,4.8], 1, 10)
    expect(result.latestDigit).toBe(8)
    expect(result.digits[6].trailingStreak).toBe(0)
    expect(result.digits[8].trailingStreak).toBe(1)
  })
  it('returns an empty result for an empty sample', () => {
    const result = analyzeLastDigits([], 2)
    expect(result.sampleSize).toBe(0)
    expect(result.mostObserved).toBeNull()
    expect(result.latestDigit).toBeNull()
  })
})
