import { describe, expect, it } from 'vitest'
import { buildCandles, evaluateCandleStrategy } from './candleEngine'

describe('candle strategy engine', () => {
  it('aggregates observations into OHLC candles', () => {
    expect(buildCandles([10, 12, 9, 11, 14, 13], 3)).toEqual([
      { open: 10, high: 12, low: 9, close: 9 },
      { open: 9, high: 14, low: 9, close: 13 },
    ])
  })
  it('detects a three-candle rising streak', () => {
    const prices = Array.from({ length: 36 }, (_, i) => 100 + i * 0.5)
    const result = evaluateCandleStrategy(prices, 'candle-streak', 'rise', 2)
    expect('error' in result).toBe(false)
    if (!('error' in result)) expect(result.signal).toBe(true)
  })
  it('detects an upside range breakout', () => {
    const prices = Array.from({ length: 60 }, (_, i) => i < 45 ? 100 + Math.sin(i) : 105 + (i - 45) * 1.4)
    const result = evaluateCandleStrategy(prices, 'breakout', 'rise', 2)
    expect('error' in result).toBe(false)
    if (!('error' in result)) expect(result.signal).toBe(true)
  })
  it('rejects too little history instead of inventing a signal', () => {
    const result = evaluateCandleStrategy([1, 2, 3], 'ema-cross', 'rise')
    expect('error' in result).toBe(true)
  })
})
