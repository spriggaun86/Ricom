import type { TimedCandle } from './candleEngine'

export const DERIV_CANDLE_GRANULARITIES = [60, 120, 180, 300, 600, 900, 1800, 3600, 7200, 14400, 28800, 86400] as const
export type DerivCandleGranularity = typeof DERIV_CANDLE_GRANULARITIES[number]

export type DerivHistoryRequest = {
  ticks_history: string
  start: number
  end: 'latest'
  style: 'candles'
  granularity: DerivCandleGranularity
  count: number
  req_id: number
}

export function buildDerivHistoryRequest(
  symbol: string,
  granularity: number,
  lookbackCandles: number,
  nowEpoch = Math.floor(Date.now() / 1000),
): DerivHistoryRequest | { error: string } {
  if (!/^[A-Za-z0-9_]{2,30}$/.test(symbol)) return { error: 'Choose a valid Deriv market symbol.' }
  if (!DERIV_CANDLE_GRANULARITIES.includes(granularity as DerivCandleGranularity)) return { error: 'Choose a supported Deriv candle interval.' }
  if (!Number.isInteger(lookbackCandles) || lookbackCandles < 50 || lookbackCandles > 1000) return { error: 'History range must be between 50 and 1,000 candles.' }
  if (!Number.isInteger(nowEpoch) || nowEpoch <= 0) return { error: 'A valid current timestamp is required.' }
  return {
    ticks_history: symbol,
    start: nowEpoch - granularity * lookbackCandles,
    end: 'latest',
    style: 'candles',
    granularity: granularity as DerivCandleGranularity,
    count: lookbackCandles,
    req_id: 1,
  }
}

/** Validate and align Deriv OHLC history. Missing intervals remain explicit null gaps. */
export function parseDerivCandles(payload: unknown, granularity: number, nowEpoch = Math.floor(Date.now() / 1000)): (TimedCandle | null)[] | { error: string } {
  if (!DERIV_CANDLE_GRANULARITIES.includes(granularity as DerivCandleGranularity)) return { error: 'Unsupported candle interval in history response.' }
  if (!payload || typeof payload !== 'object') return { error: 'Deriv returned an invalid history response.' }
  const root = payload as Record<string, unknown>
  if (root.error && typeof root.error === 'object') {
    const message = (root.error as Record<string, unknown>).message
    return { error: typeof message === 'string' ? message : 'Deriv could not return historical candles.' }
  }
  if (Array.isArray(root.errors) && root.errors.length) {
    const first = root.errors[0]
    const message = first && typeof first === 'object' ? (first as Record<string, unknown>).message : null
    return { error: typeof message === 'string' ? message : 'Deriv rejected the historical candle request.' }
  }
  if (!Array.isArray(root.candles)) return { error: 'Deriv returned no candle history for this market.' }
  const valid = new Map<number, TimedCandle>()
  for (const item of root.candles) {
    if (!item || typeof item !== 'object') continue
    const candle = item as Record<string, unknown>
    const epoch = Number(candle.epoch)
    const open = Number(candle.open), high = Number(candle.high), low = Number(candle.low), close = Number(candle.close)
    if (!Number.isInteger(epoch) || epoch <= 0 || ![open, high, low, close].every(Number.isFinite)) continue
    if ([open, high, low, close].some(value => value <= 0) || high < Math.max(open, close, low) || low > Math.min(open, close, high)) continue
    const startEpoch = Math.floor(epoch / granularity) * granularity
    // Exclude the still-forming candle at the right edge to prevent partial-bar look-ahead.
    if (startEpoch + granularity > nowEpoch) continue
    valid.set(startEpoch, { startEpoch, endEpoch: startEpoch + granularity, open, high, low, close })
  }
  const sorted = [...valid.values()].sort((a, b) => a.startEpoch - b.startEpoch)
  if (!sorted.length) return { error: 'Deriv history contained no completed, valid OHLC candles yet.' }
  const first = sorted[0].startEpoch, last = sorted[sorted.length - 1].startEpoch
  if ((last - first) / granularity > 2000) return { error: 'The returned history range is too large to process safely.' }
  const byEpoch = new Map(sorted.map(candle => [candle.startEpoch, candle]))
  const aligned: (TimedCandle | null)[] = []
  for (let epoch = first; epoch <= last; epoch += granularity) aligned.push(byEpoch.get(epoch) || null)
  return aligned
}
