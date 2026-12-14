import { useEffect, useRef, useState } from 'react'
import { Activity, Download, FlaskConical, RefreshCw } from 'lucide-react'
import { backtestCandleStrategyWithValidation, type BacktestValidationResult, type CandleRule } from '../lib/candleEngine'
import { buildDerivHistoryRequest, DERIV_CANDLE_GRANULARITIES, parseDerivCandles } from '../lib/derivHistory'
import { buildDerivProposalRequest, parseDerivProposal } from '../lib/derivProposal'
import type { TimedCandle } from '../lib/candleEngine'

const endpoint = 'wss://api.derivws.com/trading/v1/options/ws/public'
const formatMoney = (value: number, currency: string) => { try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value) } catch { return `${currency} ${value.toFixed(2)}` } }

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
  const [payoutSource, setPayoutSource] = useState<'live' | 'manual'>('live')
  const [currency, setCurrency] = useState('USD')
  const [resultCurrency, setResultCurrency] = useState('USD')
  const [liveQuote, setLiveQuote] = useState<{ askPrice: number; payout: number; netPayoutRate: number; currency: string; expiryEpoch: number | null } | null>(null)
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

  const clearReport = () => { setResult(null); setLiveQuote(null) }

  const run = () => {
    if (loading) return
    const request = buildDerivHistoryRequest(symbol, interval, lookback)
    if ('error' in request) { setMessage(request.error); return }
    if (!Number.isFinite(stake) || stake <= 0 || stake > 1000000) { setMessage('Stake must be positive and no greater than 1,000,000.'); return }
    if (payoutSource === 'manual' && (!Number.isFinite(payout) || payout <= 0 || payout > 10)) { setMessage('Net payout assumption must be greater than 0 and no more than 10.'); return }
    const proposalRequest = payoutSource === 'live' ? buildDerivProposalRequest(symbol, direction, stake, currency, interval * Math.max(1, Math.min(100, expiryCandles))) : null
    if (proposalRequest && 'error' in proposalRequest) { setMessage(proposalRequest.error); return }
    setLoading(true)
    setResult(null)
    setLiveQuote(null)
    setMessage('Connecting to Deriv public market data…')
    const socket = new WebSocket(endpoint)
    socketRef.current = socket
    let settled = false
    let historyCandles: (TimedCandle | null)[] | null = null
    const completeBacktest = (candles: (TimedCandle | null)[], netPayoutRate: number, payoutDescription: string, actualStake = stake) => {
      const test = backtestCandleStrategyWithValidation(candles, rule, direction, Math.max(1, Math.min(100, expiryCandles)), actualStake, netPayoutRate)
      if ('error' in test) { finish(test.error); return }
      if (mountedRef.current) { setResult(test); setResultCurrency(currency) }
      finish(`Completed validation: ${test.training.trades.length} training trades and ${test.outOfSample.trades.length} held-out trades from ${candles.filter(Boolean).length} valid candles using ${payoutDescription}.`)
    }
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
      if (root.msg_type === 'candles') {
        const candles = parseDerivCandles(payload, interval)
        if ('error' in candles) { finish(candles.error); return }
        historyCandles = candles
        if (payoutSource === 'live' && proposalRequest && !('error' in proposalRequest)) {
          if (mountedRef.current) setMessage('Historical candles received. Requesting a current Deriv contract quote…')
          socket.send(JSON.stringify(proposalRequest))
          return
        }
        completeBacktest(candles, payout, 'manual payout assumption')
        return
      }
      if (root.msg_type === 'proposal' && historyCandles) {
        const quote = parseDerivProposal(payload, currency)
        if ('error' in quote) { finish(quote.error); return }
        if (mountedRef.current) setLiveQuote(quote)
        completeBacktest(historyCandles, quote.netPayoutRate, `current Deriv quote: ${formatMoney(quote.askPrice, currency)} stake / ${formatMoney(quote.payout, currency)} total payout`, quote.askPrice)
        return
      }
      if (root.error || root.errors) {
        const error = historyCandles ? parseDerivProposal(payload) : parseDerivCandles(payload, interval)
        finish('error' in error ? error.error : 'Deriv could not complete the research request.')
      }
    }
    socket.onerror = () => { finish('Could not connect to Deriv history. Check your internet connection.') }
    socket.onclose = () => { if (!settled) finish('Deriv closed the history connection before returning candles.') }
  }

  const exportCsv = () => {
    if (!result) return
    const rows = [
      ['period','signal_epoch','entry_epoch','expiry_epoch','entry_price','exit_price','outcome',`net_profit_${resultCurrency.toLowerCase()}`],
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
      <div className="field-group"><label>CANDLE INTERVAL</label><select className="rule-select" value={interval} onChange={event => { setInterval(Number(event.target.value)); clearReport() }} disabled={loading}>{DERIV_CANDLE_GRANULARITIES.map(value => <option key={value} value={value}>{value < 3600 ? `${value / 60} minute${value === 60 ? '' : 's'}` : `${value / 3600} hour${value === 3600 ? '' : 's'}`}</option>)}</select></div>
      <div className="field-group"><label>HISTORY DEPTH</label><select className="rule-select" value={lookback} onChange={event => { setLookback(Number(event.target.value)); clearReport() }} disabled={loading}><option value={100}>100 candles</option><option value={250}>250 candles</option><option value={500}>500 candles</option><option value={1000}>1,000 candles</option></select></div>
    </div>
    <div className="two-fields">
      <div className="field-group"><label>REFERENCE STAKE ({currency.toUpperCase()})</label><input type="number" min="0.01" max="1000000" step="0.01" value={stake} onChange={event => { setStake(Number(event.target.value)); clearReport() }} disabled={loading}/></div>
      <div className="field-group"><label>DERIV ACCOUNT CURRENCY</label><input type="text" maxLength={20} value={currency} onChange={event => { setCurrency(event.target.value.toUpperCase()); clearReport() }} disabled={loading} placeholder="USD"/></div>
    </div>
    <div className="two-fields">
      <div className="field-group"><label>PAYOUT SOURCE</label><select className="rule-select" value={payoutSource} onChange={event => { setPayoutSource(event.target.value as 'live' | 'manual'); clearReport() }} disabled={loading}><option value="live">Current Deriv quote</option><option value="manual">Manual net payout</option></select></div>
      {payoutSource === 'live'
        ? <div className="field-group"><label>QUOTE DURATION</label><div className="live-buffer">{interval * Math.max(1, Math.min(100, expiryCandles))} seconds · {direction === 'rise' ? 'CALL' : 'PUT'}</div></div>
        : <div className="field-group"><label>MANUAL NET PAYOUT RATE</label><input type="number" min="0.01" max="10" step="0.01" value={payout} onChange={event => { setPayout(Number(event.target.value)); clearReport() }} disabled={loading}/></div>}
    </div>
    <div className="lab-rule-strip"><span className="lab-rule-icon"><Activity size={17}/></span><div><strong>{rule} · {direction.toUpperCase()}</strong><small>{expiryCandles} candle expiry · {symbol} · read-only public history</small></div></div>
    <div className="builder-actions"><button className="button button-primary" onClick={run} disabled={loading}><RefreshCw size={15}/>{loading ? 'Loading history…' : 'Fetch history & backtest'}</button><button className="button button-secondary" onClick={exportCsv} disabled={!result}><Download size={15}/> Export trades</button></div>
    {result && <>
      <div className="report-indicator"><span>Chronological validation split</span><strong>{result.trainingCandles} training candles · {result.outOfSampleCandles} held-out candles · split {new Date(result.splitEpoch * 1000).toLocaleString()}</strong></div>
      {liveQuote && payoutSource === 'live' && <div className="report-indicator"><span>Current Deriv quote snapshot · {liveQuote.currency}</span><strong>Stake {formatMoney(liveQuote.askPrice, liveQuote.currency)} · Total payout {formatMoney(liveQuote.payout, liveQuote.currency)} · Net return {((liveQuote.netPayoutRate) * 100).toFixed(1)}%</strong></div>}
      <div className="panel-kicker">IN-SAMPLE · TRAINING PERIOD</div>
      <div className="report-metrics historical-metrics">
        <div><small>WIN RATE</small><strong>{result.training.winRate.toFixed(1)}%</strong><span>{result.training.wins} wins · {result.training.losses} losses · {result.training.ties} ties</span></div>
        <div><small>NET RESEARCH P/L</small><strong className={result.training.netProfit >= 0 ? 'positive-text' : 'negative-text'}>{formatMoney(result.training.netProfit, resultCurrency)}</strong><span>{formatMoney(result.training.stakeTotal, resultCurrency)} total stake</span></div>
        <div><small>MAX DRAWDOWN</small><strong>{formatMoney(result.training.maxDrawdown, resultCurrency)}</strong><span>Peak-to-trough research equity</span></div>
        <div><small>EXPECTANCY / TRADE</small><strong>{formatMoney(result.training.expectancy, resultCurrency)}</strong><span>{result.training.trades.length} completed trades</span></div>
      </div>
      <div className="panel-kicker">OUT-OF-SAMPLE · HELD-OUT PERIOD</div>
      <div className="report-metrics historical-metrics">
        <div><small>WIN RATE</small><strong>{result.outOfSample.winRate.toFixed(1)}%</strong><span>{result.outOfSample.wins} wins · {result.outOfSample.losses} losses · {result.outOfSample.ties} ties</span></div>
        <div><small>NET RESEARCH P/L</small><strong className={result.outOfSample.netProfit >= 0 ? 'positive-text' : 'negative-text'}>{formatMoney(result.outOfSample.netProfit, resultCurrency)}</strong><span>{formatMoney(result.outOfSample.stakeTotal, resultCurrency)} total stake</span></div>
        <div><small>MAX DRAWDOWN</small><strong>{formatMoney(result.outOfSample.maxDrawdown, resultCurrency)}</strong><span>Peak-to-trough research equity</span></div>
        <div><small>EXPECTANCY / TRADE</small><strong>{formatMoney(result.outOfSample.expectancy, resultCurrency)}</strong><span>{result.outOfSample.trades.length} completed trades</span></div>
      </div>
      <div className="report-indicator"><span>Out-of-sample payout edge · ties excluded from win-rate comparison</span><strong>{result.outOfSample.evidence.decisiveWinRate === null || result.outOfSample.evidence.breakEvenWinRate === null || result.outOfSample.evidence.edgePercentagePoints === null ? 'Insufficient decisive outcomes' : `Observed ${result.outOfSample.evidence.decisiveWinRate.toFixed(1)}% · break-even ${result.outOfSample.evidence.breakEvenWinRate.toFixed(1)}% · edge ${result.outOfSample.evidence.edgePercentagePoints.toFixed(1)} percentage points`}</strong></div>
      {result.outOfSample.evidence.wilson95 && <p className="billing-footnote">Approximate 95% Wilson interval for decisive outcomes: {result.outOfSample.evidence.wilson95.lower.toFixed(1)}%–{result.outOfSample.evidence.wilson95.upper.toFixed(1)}%. This simple interval assumes independent outcomes; overlapping or correlated signals can make it overconfident. It is evidence, not proof of a durable edge.</p>}
      {result.warnings.map((warning, index) => <p className="market-error" key={index}>{warning}</p>)}
    </>}
    <div className="run-message"><span className="message-dot"/>{message}</div>
    <p className="billing-footnote">Historical research only. When live quotes are selected, the current Deriv proposal's net payout is used as a snapshot proxy for every historical trade; it is not historical payout data. Manual mode uses the entered net payout assumption. Training and held-out periods are chronological; prior candles are used only to warm up indicators. This model excludes spread, slippage, latency, contract rejection, fees and quote changes. Results do not predict future performance and do not place orders.</p>
  </section>
}
