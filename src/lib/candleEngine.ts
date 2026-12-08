export type Candle = { open: number; high: number; low: number; close: number }
export type CandleRule = 'ema-cross' | 'rsi-reversal' | 'breakout' | 'candle-streak'
export type CandleEvaluation = {
  signal: boolean
  percent: number
  candlesChecked: number
  evaluatedSignals: number
  resolvedSignals: number
  favorableSignals: number
  indicatorValue: string
  summary: string
  candles: Candle[]
}
export type CandleEvaluationResult = CandleEvaluation | { error: string }

export function buildCandles(prices: number[], ticksPerCandle = 3): Candle[] {
  if (!Number.isInteger(ticksPerCandle) || ticksPerCandle < 1) return []
  const valid = prices.filter(Number.isFinite)
  const candles: Candle[] = []
  for (let start = 0; start < valid.length; start += ticksPerCandle) {
    const slice = valid.slice(start, start + ticksPerCandle)
    if (!slice.length) continue
    const previousClose = start > 0 ? valid[start - 1] : slice[0]
    candles.push({
      open: previousClose,
      high: Math.max(previousClose, ...slice),
      low: Math.min(previousClose, ...slice),
      close: slice[slice.length - 1],
    })
  }
  return candles
}

function ema(values: number[], period: number, end = values.length - 1): number {
  const start = Math.max(0, end - period * 4)
  const alpha = 2 / (period + 1)
  let result = values[start]
  for (let i = start + 1; i <= end; i++) result = values[i] * alpha + result * (1 - alpha)
  return result
}

function rsi(values: number[], period = 7, end = values.length - 1): number {
  const start = Math.max(1, end - period + 1)
  let gains = 0
  let losses = 0
  for (let i = start; i <= end; i++) {
    const change = values[i] - values[i - 1]
    if (change > 0) gains += change
    else losses -= change
  }
  if (losses === 0) return gains === 0 ? 50 : 100
  if (gains === 0) return 0
  return 100 - 100 / (1 + gains / losses)
}

function ruleAt(candles: Candle[], index: number, rule: CandleRule, direction: 'rise' | 'fall'): { match: boolean; value: string } {
  const closes = candles.slice(0, index + 1).map(c => c.close)
  const current = candles[index]
  if (rule === 'ema-cross') {
    if (index < 8) return { match: false, value: 'Warming up' }
    const fast = ema(closes, 5, index)
    const slow = ema(closes, 13, index)
    return { match: direction === 'rise' ? fast > slow : fast < slow, value: `EMA 5 ${fast.toFixed(4)} · EMA 13 ${slow.toFixed(4)}` }
  }
  if (rule === 'rsi-reversal') {
    if (index < 7) return { match: false, value: 'Warming up' }
    const value = rsi(closes, 7, index)
    return { match: direction === 'rise' ? value <= 35 : value >= 65, value: `RSI 7 · ${value.toFixed(1)}` }
  }
  if (rule === 'breakout') {
    if (index < 8) return { match: false, value: 'Warming up' }
    const prior = candles.slice(index - 8, index)
    const ceiling = Math.max(...prior.map(c => c.high))
    const floor = Math.min(...prior.map(c => c.low))
    return { match: direction === 'rise' ? current.close > ceiling : current.close < floor, value: direction === 'rise' ? `Close ${current.close.toFixed(4)} / range high ${ceiling.toFixed(4)}` : `Close ${current.close.toFixed(4)} / range low ${floor.toFixed(4)}` }
  }
  if (index < 2) return { match: false, value: 'Warming up' }
  const recent = candles.slice(index - 2, index + 1)
  const streak = recent.every(c => direction === 'rise' ? c.close > c.open : c.close < c.open)
  return { match: streak, value: `${recent.filter(c => c.close !== c.open).length}/3 directional candles` }
}

export function evaluateCandleStrategy(
  prices: number[],
  rule: CandleRule,
  direction: 'rise' | 'fall',
  duration = 3,
): CandleEvaluationResult {
  if (!prices.length || prices.some(value => !Number.isFinite(value))) return { error: 'Add valid market prices before running the candle engine.' }
  const candles = buildCandles(prices, 3)
  const minimum = rule === 'ema-cross' || rule === 'breakout' ? 9 : rule === 'rsi-reversal' ? 8 : 3
  if (candles.length < minimum) return { error: `This rule needs at least ${minimum} candles. Add more demo or live observations.` }
  const horizon = Math.max(1, Math.min(10, Math.round(duration)))
  const latest = ruleAt(candles, candles.length - 1, rule, direction)
  let evaluatedSignals = 0
  let resolvedSignals = 0
  let favorableSignals = 0
  let checked = 0
  for (let i = minimum - 1; i < candles.length; i++) {
    const result = ruleAt(candles, i, rule, direction)
    checked++
    if (!result.match) continue
    evaluatedSignals++
    if (i + horizon < candles.length) {
      resolvedSignals++
      const delta = candles[i + horizon].close - candles[i].close
      if (direction === 'rise' ? delta > 0 : delta < 0) favorableSignals++
    }
  }
  const percent = resolvedSignals ? Math.round(favorableSignals / resolvedSignals * 100) : 0
  const ruleNames: Record<CandleRule, string> = {
    'ema-cross': 'EMA trend alignment',
    'rsi-reversal': 'RSI mean-reversion zone',
    breakout: 'Price range breakout',
    'candle-streak': 'Three-candle momentum',
  }
  return {
    signal: latest.match,
    percent,
    candlesChecked: checked,
    evaluatedSignals,
    resolvedSignals,
    favorableSignals,
    indicatorValue: latest.value,
    summary: `${ruleNames[rule]} · ${latest.match ? 'condition active' : 'condition not active'}`,
    candles,
  }
}
