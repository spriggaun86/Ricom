import { useEffect, useRef, useState } from 'react'
import { Activity, Download, FlaskConical, RefreshCw } from 'lucide-react'
import { backtestCandleStrategyWithValidation, type BacktestValidationResult, type CandleRule } from '../lib/candleEngine'
import { buildDerivHistoryRequest, DERIV_CANDLE_GRANULARITIES, parseDerivCandles } from '../lib/derivHistory'

const endpoint = 'wss://api.derivws.com/trading/v1/options/ws/public'
const formatMoney = (value: number) => `$${value.toFixed(2)}`

export default function HistoricalBacktest({ symbol, marketName, rule, direction, expiryCandles }: {
  symbol: string
  marketName: string
  rule: CandleRule
  direction: 'rise' | 'fall'
  expiryCandles: number
}) {
  const [interval, setInterval] = useState(60)
  const [lookback, setLookback] = useState(500)
  const [stake, setStake] = useState(1)
  const [payout, setPayout] = useState(0.8)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('Load actual historical Deriv candles to run a payout-aware research test.')
  const [result, setResult] = useState<BacktestValidationResult | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const timeoutRef = useRef<number | null>(null)
  const mountedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
      timeoutRef.current = null
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [])

  const run = () => {
    if (loading) return
    const request = buildDerivHistoryRequest(symbol, interval, lookback)
    if ('error' in request) { setMessage(request.error); return }
    if (!Number.isFinite(stake) || stake <= 0 || stake > 1000000) { setMessage('Stake must be between $0.01 and $1,000,000.'); return }
    if (!Number.isFinite(payout) || payout <= 0 || payout > 10) { setMessage('Net payout assumption must be greater than 0 and no more than 10.'); return }
    setLoading(true)
    setResult(null)
    setMessage('Connecting to Deriv public market data…')
    const socket = new WebSocket(endpoint)
    socketRef.current = socket
    let settled = false
    const finish = (nextMessage: string) => {
      if (settled) return
      settled = true
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
      timeoutRef.current = null
      if (mountedRef.current) {
        setLoading(false)
        setMessage(nextMessage)
      }
      if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) socket.close()
      if (socketRef.current === socket) socketRef.current = null
    }
    timeoutRef.current = window.setTimeout(() => finish('Deriv history request timed out. Check your connection and retry.'), 15000)
    socket.onopen = () => {
      setMessage('Requesting timestamped OHLC history…')
      socket.send(JSON.stringify(request))
    }
    socket.onmessage = event => {
      let payload: unknown
      try { payload = JSON.parse(event.data) } catch { finish('Deriv sent an unreadable response. Please retry.'); return }
      const root = payload as Record<string, unknown>
      if (root.msg_type !== 'candles' && !root.error && !root.errors) return
      const candles = parseDerivCandles(payload, interval)
      if ('error' in candles) { finish(candles.error); return }
      const test = backtestCandleStrategyWithValidation(candles, rule, direction, Math.max(1, Math.min(100, expiryCandles)), stake, payout)
      if ('error' in test) { finish(test.error); return }
      setResult(test)
      finish(`Completed chronological validation: ${test.training.trades.length} training trades and ${test.outOfSample.trades.length} held-out trades from ${candles.filter(Boolean).length} valid Deriv candles.`)
    }
    socket.onerror = () => { finish('Could not connect to Deriv history. Check your internet connection.') }
    socket.onclose = () => { if (!settled) finish('Deriv closed the history connection before returning candles.') }
  }

  const exportCsv = () => {
    if (!result) return
    const rows = [
      ['period','signal_epoch','entry_epoch','expiry_epoch','entry_price','exit_price','outcome','net_profit_usd'],
      ...result.training.trades.map(trade => ['training', trade.signalEpoch, trade.entryEpoch, trade.expiryEpoch, trade.entryPrice, trade.exitPrice, trade.outcome, trade.profit]),
      ...result.outOfSample.trades.map(trade => ['out_of_sample', trade.signalEpoch, trade.entryEpoch, trade.expiryEpoch, trade.entryPrice, trade.exitPrice, trade.outcome, trade.profit]),
    ]
    const csv = rows.map(row => row.map(value => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `ricom-${symbol}-backtest.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return <section className="panel historical-backtest">
    <div className="panel-heading"><div><div className="panel-kicker">DERIV HISTORICAL DATA · RESEARCH ONLY</div><h2>Historical strategy backtest</h2></div><FlaskConical size={19}/></div>
    <p className="sequence-help">Fetch real timestamped OHLC candles for <strong>{marketName || symbol}</strong>, then replay your selected rule using next-candle entries. Missing time intervals are preserved as gaps.</p>
    <div className="two-fields">
      <div className="field-group"><label>CANDLE INTERVAL</label><select className="rule-select" value={interval} onChange={event => setInterval(Number(event.target.value))}>{DERIV_CANDLE_GRANULARITIES.map(value => <option key={value} value={value}>{value < 3600 ? `${value / 60} minute${value === 60 ? '' : 's'}` : `${value / 3600} hour${value === 3600 ? '' : 's'}`}</option>)}</select></div>
      <div className="field-group"><label>HISTORY DEPTH</label><select className="rule-select" value={lookback} onChange={event => setLookback(Number(event.target.value))}><option value={100}>100 candles</option><option value={250}>250 candles</option><option value={500}>500 candles</option><option value={1000}>1,000 candles</option></select></div>
    </div>
    <div className="two-fields">
      <div className="field-group"><label>REFERENCE STAKE (USD)</label><input type="number" min="0.01" max="1000000" step="0.01" value={stake} onChange={event => setStake(Number(event.target.value))}/></div>
      <div className="field-group"><label>NET PAYOUT ASSUMPTION</label><input type="number" min="0.01" max="10" step="0.01" value={payout} onChange={event => setPayout(Number(event.target.value))}/></div>
    </div>
    <div className="lab-rule-strip"><span className="lab-rule-icon"><Activity size={17}/></span><div><strong>{rule} · {direction.toUpperCase()}</strong><small>{expiryCandles} candle expiry · {symbol} · read-only public history</small></div></div>
    <div className="builder-actions"><button className="button button-primary" onClick={run} disabled={loading}><RefreshCw size={15}/>{loading ? 'Loading history…' : 'Fetch history & backtest'}</button><button className="button button-secondary" onClick={exportCsv} disabled={!result}><Download size={15}/> Export trades</button></div>
    {result && <>
      <div className="report-indicator"><span>Chronological validation split</span><strong>{result.trainingCandles} training candles · {result.outOfSampleCandles} held-out candles · split {new Date(result.splitEpoch * 1000).toLocaleString()}</strong></div>
      <div className="panel-kicker">IN-SAMPLE · TRAINING PERIOD</div>
      <div className="report-metrics historical-metrics">
        <div><small>WIN RATE</small><strong>{result.training.winRate.toFixed(1)}%</strong><span>{result.training.wins} wins · {result.training.losses} losses · {result.training.ties} ties</span></div>
        <div><small>NET RESEARCH P/L</small><strong className={result.training.netProfit >= 0 ? 'positive-text' : 'negative-text'}>{formatMoney(result.training.netProfit)}</strong><span>{formatMoney(result.training.stakeTotal)} total stake</span></div>
        <div><small>MAX DRAWDOWN</small><strong>{formatMoney(result.training.maxDrawdown)}</strong><span>Peak-to-trough research equity</span></div>
        <div><small>EXPECTANCY / TRADE</small><strong>{formatMoney(result.training.expectancy)}</strong><span>{result.training.trades.length} completed trades</span></div>
      </div>
      <div className="panel-kicker">OUT-OF-SAMPLE · HELD-OUT PERIOD</div>
      <div className="report-metrics historical-metrics">
        <div><small>WIN RATE</small><strong>{result.outOfSample.winRate.toFixed(1)}%</strong><span>{result.outOfSample.wins} wins · {result.outOfSample.losses} losses · {result.outOfSample.ties} ties</span></div>
        <div><small>NET RESEARCH P/L</small><strong className={result.outOfSample.netProfit >= 0 ? 'positive-text' : 'negative-text'}>{formatMoney(result.outOfSample.netProfit)}</strong><span>{formatMoney(result.outOfSample.stakeTotal)} total stake</span></div>
        <div><small>MAX DRAWDOWN</small><strong>{formatMoney(result.outOfSample.maxDrawdown)}</strong><span>Peak-to-trough research equity</span></div>
        <div><small>EXPECTANCY / TRADE</small><strong>{formatMoney(result.outOfSample.expectancy)}</strong><span>{result.outOfSample.trades.length} completed trades</span></div>
      </div>
      {result.warnings.map((warning, index) => <p className="market-error" key={index}>{warning}</p>)}
    </>}
    <div className="run-message"><span className="message-dot"/>{message}</div>
    <p className="billing-footnote">Historical research only. The payout is a manually entered NET assumption, not a live Deriv quote. Training and held-out periods are chronological; prior candles are used only to warm up indicators. This model excludes spread, slippage, latency, contract rejection, fees and quote changes. Results do not predict future performance and do not place orders.</p>
  </section>
}
