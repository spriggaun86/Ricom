import { describe, expect, it } from 'vitest'
import { buildDerivHistoryRequest, parseDerivCandles } from './derivHistory'

describe('Deriv historical candle adapter', () => {
  it('builds a bounded public OHLC history request', () => {
    expect(buildDerivHistoryRequest('1HZ100V', 60, 500, 100000)).toEqual({
      ticks_history: '1HZ100V', start: 70000, end: 'latest', style: 'candles', granularity: 60, count: 500, req_id: 1,
    })
  })

  it('rejects unsupported symbols, intervals and ranges', () => {
    expect('error' in buildDerivHistoryRequest('bad symbol', 60, 500)).toBe(true)
    expect('error' in buildDerivHistoryRequest('R_100', 30, 500)).toBe(true)
    expect('error' in buildDerivHistoryRequest('R_100', 60, 10)).toBe(true)
  })

  it('validates OHLC and keeps missing candle intervals as gaps', () => {
    const result = parseDerivCandles({ candles: [
      { epoch: 120, open: 12, high: 14, low: 11, close: 13 },
      { epoch: 60, open: 10, high: 12, low: 9, close: 11 },
      { epoch: 240, open: 15, high: 16, low: 14, close: 15 },
      { epoch: 300, open: 15, high: 14, low: 13, close: 14 },
    ] }, 60)
    expect('error' in result).toBe(false)
    if (!('error' in result)) {
      expect(result).toHaveLength(4)
      expect(result[0]?.open).toBe(10)
      expect(result[1]?.open).toBe(12)
      expect(result[2]).toBeNull()
      expect(result[3]?.open).toBe(15)
    }
  })

  it('rejects empty or malformed candle responses', () => {
    expect('error' in parseDerivCandles({}, 60)).toBe(true)
    expect('error' in parseDerivCandles({ candles: [{ epoch: 60, open: 1, high: 0, low: 1, close: 1 }] }, 60)).toBe(true)
  })

  it('surfaces Deriv API errors', () => {
    expect(parseDerivCandles({ error: { message: 'Market unavailable' } }, 60)).toEqual({ error: 'Market unavailable' })
  })
  it('surfaces structured public websocket errors', () => {
    expect(parseDerivCandles({ errors: [{ status: 400, message: 'Invalid symbol' }] }, 60)).toEqual({ error: 'Invalid symbol' })
    expect(parseDerivCandles({ errors: [{ status: 400 }] }, 60)).toEqual({ error: 'Deriv rejected the historical candle request.' })
  })

})
