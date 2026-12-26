import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { evaluateCandleStrategy, type CandleRule } from '../lib/candleEngine'

type Order = { id: string; symbol: string; direction: string; stake: number; status: string; profit: number | null }
type Status = { enabled: boolean; stopped: boolean; orders: Order[] }

const RULES: CandleRule[] = ['ema-cross', 'rsi-reversal', 'breakout', 'candle-streak', 'sma-cross', 'macd-cross',
  'bollinger-reversal', 'stochastic-reversal', 'atr-breakout', 'inside-bar', 'engulfing', 'donchian-midline']

async function call(body: Record<string, unknown>) {
  if (!supabase) throw new Error('Sign-in is not configured.')
  const { data, error } = await supabase.functions.invoke('deriv-demo-trade', { body })
  if (error) {
    const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
    throw new Error(detail?.error || error.message)
  }
  return data
}

export default function DemoTradingDesk({ userId, symbol, ticks }: { userId: string | null; symbol: string; ticks: number[] }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [stake, setStake] = useState(1)
  const [seconds, setSeconds] = useState(30)
  const [rule, setRule] = useState<CandleRule>('ema-cross')
  const [direction, setDirection] = useState<'rise' | 'fall'>('rise')
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')
  const busy = useRef(false)
  // Starts true so that a signal already present when the bot starts is not traded.
  const signalled = useRef(true)

  const refresh = async () => {
    try { setStatus(await call({ action: 'status' })) }
    catch (error) { setRunning(false); setMessage(error instanceof Error ? error.message : 'Demo trading is unavailable.') }
  }

  const place = async (side: 'rise' | 'fall') => {
    if (busy.current) return
    busy.current = true
    try {
      await call({ action: 'place', requestId: crypto.randomUUID(), symbol, direction: side, stake, durationSeconds: seconds })
      setMessage('Demo order placed.')
    } catch (error) {
      setRunning(false)
      setMessage(error instanceof Error ? error.message : 'The demo order failed.')
    } finally {
      await refresh()
      busy.current = false
    }
  }

  useEffect(() => { setRunning(false); setStatus(null); if (userId) void refresh() }, [userId])

  // A changed market or rule must be restarted on purpose.
  useEffect(() => { setRunning(false) }, [symbol, rule, direction])

  const hasOpen = status?.orders.some(order => order.status === 'open') ?? false
  useEffect(() => {
    if (!hasOpen) return
    const timer = window.setInterval(() => void refresh(), 10000)
    return () => window.clearInterval(timer)
  }, [hasOpen])

  useEffect(() => {
    if (!running) { signalled.current = true; return }
    if (!ticks.length) return
    const result = evaluateCandleStrategy(ticks, rule, direction)
    if ('error' in result) return
    const fresh = result.signal && !signalled.current
    signalled.current = result.signal
    const waiting = status?.orders.some(order => ['pending', 'open', 'unknown'].includes(order.status))
    if (fresh && !waiting) void place(direction)
  }, [running, ticks])

  const toggleStop = async () => {
    setRunning(false)
    try { await call({ action: status?.stopped ? 'resume' : 'stop' }); await refresh() }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Could not change the emergency stop.') }
  }

  const ready = Boolean(userId && status?.enabled && !status.stopped)

  return (
    <section className="panel payment-panel">
      <div className="panel-heading">
        <div><div className="panel-kicker">DERIV DEMO ONLY</div><h2>Demo trading bot</h2></div>
        <span className={running ? 'billing-status active' : 'billing-status'}>{running ? 'RUNNING' : 'OFF'}</span>
      </div>
      <p className="billing-footnote">Virtual funds only. Max stake 10, daily loss limit 25, one order at a time, 20 orders a day, stops after 3 losses in a row. The bot runs only while this screen is open.</p>
      {!userId && <p>Sign in and connect Deriv to use demo trading.</p>}
      {status && !status.enabled && <p>Demo trading is switched off by the administrator.</p>}
      <div className="settings-row"><span>Stake</span><input type="number" min={0.35} max={10} step={0.01} value={stake} disabled={running} onChange={event => setStake(Number(event.target.value))} /></div>
      <div className="settings-row"><span>Duration (seconds)</span><input type="number" min={15} max={300} step={1} value={seconds} disabled={running} onChange={event => setSeconds(Number(event.target.value))} /></div>
      <div className="settings-row"><span>Bot rule</span><select value={rule} onChange={event => setRule(event.target.value as CandleRule)}>{RULES.map(item => <option key={item} value={item}>{item}</option>)}</select></div>
      <div className="settings-row"><span>Bot direction</span><select value={direction} onChange={event => setDirection(event.target.value as 'rise' | 'fall')}><option value="rise">Rise</option><option value="fall">Fall</option></select></div>
      <div className="deriv-connect-actions">
        <button className="button button-primary" disabled={!ready} onClick={() => setRunning(value => !value)}>{running ? 'Stop bot' : 'Start bot'}</button>
        <button className="button button-secondary" disabled={!ready} onClick={() => void place('rise')}>Demo rise</button>
        <button className="button button-secondary" disabled={!ready} onClick={() => void place('fall')}>Demo fall</button>
        <button className="button button-secondary" disabled={!userId || !status} onClick={() => void toggleStop()}>{status?.stopped ? 'Clear emergency stop' : 'Emergency stop'}</button>
        <button className="button button-secondary" disabled={!userId} onClick={() => void refresh()}>Refresh</button>
      </div>
      {message && <div className="run-message" role="status"><span className="message-dot"/>{message}</div>}
      {status?.orders.map(order => (
        <div className="settings-row" key={order.id}>
          <span>{order.symbol} · {order.direction} · {order.stake}</span>
          <strong>{order.status}{order.profit === null ? '' : ` ${order.profit}`}</strong>
        </div>
      ))}
    </section>
  )
}
