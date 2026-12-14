import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, AlertTriangle, Bot, CheckCircle2, Clock3, RefreshCw, ShieldCheck, Users, Wifi, WifiOff } from 'lucide-react'
import MarketTimeline from './MarketTimeline'
import { supabase } from '../lib/supabase'
import { evaluateCandleStrategy, type CandleRule } from '../lib/candleEngine'

type Metrics = {
  total_users: number
  online_users: number
  active_subscriptions: number
  strategy_tests: number
  active_simulations: number
  admin_accounts: number
  live_broker_deals: number | null
  broker_execution_connected: boolean
  updated_at: string
}
type Suggestion = { ruleType: CandleRule; direction: 'rise' | 'fall'; duration: number; percent: number; resolved: number; triggers: number; summary: string }
type ProtectionSession = { id:string; user_id:string; mode:string; status:string; market_symbol:string; heartbeat_at:string; paused_at:string|null; pause_reason:string|null; created_at:string }
const rules: CandleRule[] = ['ema-cross','sma-cross','rsi-reversal','macd-cross','bollinger-reversal','stochastic-reversal','breakout','atr-breakout','inside-bar','engulfing','candle-streak','donchian-midline']
const labels: Record<CandleRule,string> = {
  'ema-cross':'EMA 9/21 trend','sma-cross':'SMA 20/50 trend','rsi-reversal':'RSI 14 reversal','macd-cross':'MACD 12/26/9',
  'bollinger-reversal':'Bollinger bands','stochastic-reversal':'Stochastic 14','breakout':'20-candle breakout','atr-breakout':'ATR-buffered breakout',
  'inside-bar':'Inside-bar compression','engulfing':'Engulfing candle','candle-streak':'Three-candle momentum','donchian-midline':'Donchian channel bias'
}
const blankMetrics: Metrics = { total_users:0, online_users:0, active_subscriptions:0, strategy_tests:0, active_simulations:0, admin_accounts:0, live_broker_deals:null, broker_execution_connected:false, updated_at:'' }

export default function AdminConsole({ onUseSuggestion, onAskSpriggo }: {
  onUseSuggestion: (value: { name:string; ruleType:CandleRule; direction:'rise'|'fall'; duration:number }) => void
  onAskSpriggo: (prompt:string) => void
}) {
  const [metrics,setMetrics] = useState<Metrics>(blankMetrics)
  const [loading,setLoading] = useState(true)
  const [error,setError] = useState('')
  const [protectionSessions,setProtectionSessions] = useState<ProtectionSession[]>([])
  const [protectionError,setProtectionError] = useState('')
  const [ticks,setTicks] = useState<number[]>([])
  const [market,setMarket] = useState({symbol:'1HZ100V',name:'Volatility 100 (1s) Index'})
  const refresh = useCallback(async () => {
    if (!supabase) { setError('Supabase is not configured.'); setLoading(false); return }
    const { data, error: rpcError } = await supabase.rpc('ricom_admin_overview')
    if (rpcError) { setError(rpcError.message); setLoading(false); return }
    setMetrics({ ...blankMetrics, ...(data as Partial<Metrics>) })
    const { data: sessions, error: sessionsError } = await supabase
      .from('ricom_protection_sessions')
      .select('id,user_id,mode,status,market_symbol,heartbeat_at,paused_at,pause_reason,created_at')
      .order('created_at', { ascending: false })
      .limit(20)
    if (sessionsError) setProtectionError(sessionsError.message)
    else { setProtectionSessions((sessions || []) as ProtectionSession[]); setProtectionError('') }
    setError('')
    setLoading(false)
  }, [])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 20000)
    return () => window.clearInterval(timer)
  }, [refresh])
  const suggestions = useMemo(() => {
    if (ticks.length < 90) return []
    const candidates: Suggestion[] = []
    for (const ruleType of rules) for (const direction of ['rise','fall'] as const) {
      const result = evaluateCandleStrategy(ticks.slice(-360),ruleType,direction,3)
      if ('error' in result || result.resolvedSignals < 10) continue
      candidates.push({ ruleType,direction,duration:3,percent:result.percent,resolved:result.resolvedSignals,triggers:result.evaluatedSignals,summary:result.summary })
    }
    return candidates.sort((a,b) => b.percent-a.percent || b.resolved-a.resolved).slice(0,3)
  }, [ticks])
  const best = suggestions[0]
  return <section className="admin-console">
    <div className="admin-console-head panel">
      <div><div className="panel-kicker">OWNER OPERATIONS · DERIV FIRST</div><h2>Ricom admin command centre</h2><p>Live platform health, user presence, strategy evidence and broker readiness.</p></div>
      <button className="button button-secondary" onClick={() => { setLoading(true); void refresh() }} disabled={loading}><RefreshCw size={14}/> {loading ? 'Refreshing…' : 'Refresh metrics'}</button>
    </div>
    {error && <div className="admin-alert"><AlertTriangle size={16}/><span>Admin metrics unavailable: {error}. The server denied or could not complete the admin overview request.</span></div>}
    <div className="admin-metric-grid">
      <article className="admin-metric panel"><span><Users size={15}/> ONLINE NOW</span><strong>{loading ? '—' : metrics.online_users}</strong><small>Unique signed-in users active in the last 90 seconds</small></article>
      <article className="admin-metric panel"><span><Activity size={15}/> REGISTERED USERS</span><strong>{loading ? '—' : metrics.total_users}</strong><small>All registered Ricom accounts</small></article>
      <article className="admin-metric panel"><span><CheckCircle2 size={15}/> ACTIVE PLANS</span><strong>{loading ? '—' : metrics.active_subscriptions}</strong><small>Verified active subscriptions</small></article>
      <article className="admin-metric panel"><span><Bot size={15}/> STRATEGY TESTS</span><strong>{loading ? '—' : metrics.strategy_tests}</strong><small>Saved historical rule evaluations</small></article>
      <article className="admin-metric panel"><span><Clock3 size={15}/> RUNNING SIMULATIONS</span><strong>{loading ? '—' : metrics.active_simulations}</strong><small>Queued or running server simulations</small></article>
      <article className="admin-metric panel"><span><ShieldCheck size={15}/> ADMIN ACCOUNTS</span><strong>{loading ? '—' : metrics.admin_accounts}</strong><small>Role-based owner accounts</small></article>
    </div>
    <div className="admin-two-column">
      <section className="panel admin-broker-card">
        <div className="panel-heading"><div><div className="panel-kicker">BROKER CONNECTIVITY</div><h2>Deriv execution status</h2></div><span className="admin-state pending"><WifiOff size={13}/> NOT CONNECTED</span></div>
        <div className="admin-big-status">Public market feed <b className="admin-good"><Wifi size={13}/> READ-ONLY</b></div>
        <p>Ricom can stream Deriv prices, fetch historical candles and request public CALL/PUT price proposals. Authenticated account sessions, contract purchases, deal monitoring and real-money reconciliation are not connected yet.</p>
        <div className="admin-deal-count"><span>REAL DERIV DEALS</span><strong>Unavailable</strong><small>No authenticated execution service is connected. Paper trades are not included in this figure.</small></div>
        <div className="admin-deal-count"><span>LIVE TRADE CONTROL</span><strong>Disabled safely</strong><small>Will remain disabled until the Deriv OAuth/token flow, server-side order gateway and kill switch pass testing.</small></div>
      </section>
      <section className="panel admin-broker-card">
        <div className="panel-heading"><div><div className="panel-kicker">PLATFORM READINESS</div><h2>Operational checks</h2></div><ShieldCheck size={18}/></div>
        <div className="admin-check-row"><span>Admin role verified by database RPC</span><b className="admin-good">SERVER-SIDE</b></div>
        <div className="admin-check-row"><span>Online presence heartbeat</span><b className="admin-good">ENABLED</b></div>
        <div className="admin-check-row"><span>Deriv candles & public price proposals</span><b className="admin-good">READ-ONLY</b></div>
        <div className="admin-check-row"><span>Real-money broker execution</span><b className="admin-warn">NOT READY</b></div>
        <div className="admin-check-row"><span>Payments and subscription activation</span><b className="admin-warn">NOT READY</b></div>
        <div className="admin-check-row"><span>Admin audit trail</span><b className="admin-warn">NOT IMPLEMENTED</b></div>
      </section>
    </div>
    <section className="panel admin-protection-sessions">
      <div className="panel-heading"><div><div className="panel-kicker">DEVICE RELIABILITY · SERVER WATCHDOG</div><h2>Safe-disconnect sessions</h2></div><span className="admin-market-tag">{protectionSessions.filter(item => item.status === 'safe_paused').length} safe-paused</span></div>
      {protectionError && <div className="admin-alert"><AlertTriangle size={15}/><span>Protection session records unavailable: {protectionError}</span></div>}
      {protectionSessions.length ? <div className="admin-protection-list">{protectionSessions.map(item => <div className="admin-protection-row" key={item.id}>
        <div><strong>Account {item.user_id.slice(0,8)} · {item.market_symbol}</strong><small>{item.mode.toUpperCase()} · Last heartbeat {new Date(item.heartbeat_at).toLocaleString()}</small></div>
        <span className={item.status === 'active' ? 'admin-good' : item.status === 'safe_paused' ? 'admin-warn' : ''}>{item.status.replace('_',' ').toUpperCase()}</span>
        {item.pause_reason && <small className="admin-protection-reason">{item.pause_reason}</small>}
      </div>)}</div> : <div className="admin-no-suggestion"><ShieldCheck size={19}/><strong>No monitored sessions yet</strong><span>Customer demo monitoring sessions will appear here. Real broker protection is not active.</span></div>}
      <p className="billing-footnote">The watchdog pauses a Ricom demo session after three missed heartbeats. These records are not Deriv open-contract records and do not confirm a broker-side exit.</p>
    </section>
    <section className="panel admin-recommendations">
      <div className="panel-heading"><div><div className="panel-kicker">SPRIGGO · STRATEGY INTELLIGENCE</div><h2>Evidence-ranked strategy suggestions</h2></div><span className="admin-market-tag">{market.name} · {ticks.length} ticks</span></div>
      <MarketTimeline onTicksChange={setTicks} onMarketChange={setMarket}/>
      {best ? <div className="admin-best-suggestion"><div><span className="admin-recommend-label">TOP HISTORICAL FOLLOW-THROUGH</span><h3>{labels[best.ruleType]} · {best.direction.toUpperCase()}</h3><p>{best.summary}. This is the strongest observed historical rule in the current sample, not a forecast.</p><div className="admin-evidence">{best.percent}% follow-through · {best.resolved} resolved signals · {best.triggers} triggers</div><small>Suggested test settings: 3-candle horizon; start in demo/paper mode; cap each paper test at 0.5% of virtual equity; require a fresh signal and re-check risk before every test.</small></div><div className="admin-suggestion-actions"><button className="button button-secondary" onClick={() => onAskSpriggo(`Challenge this admin research candidate for ${market.name} (${market.symbol}): ${labels[best.ruleType]}, ${best.direction}, ${best.percent}% historical follow-through from ${best.resolved} resolved signals. Explain weaknesses, compare alternatives and propose cautious demo-only validation settings.`)}>Ask Spriggo to review</button><button className="button button-primary" onClick={() => onUseSuggestion({name:`Admin study · ${labels[best.ruleType]}`,ruleType:best.ruleType,direction:best.direction,duration:best.duration})}>Use in strategy builder</button></div></div> : <div className="admin-no-suggestion"><Bot size={20}/><strong>Collecting enough evidence</strong><span>Need at least 90 live observations and 10 resolved historical signals for a rule before ranking it. Until then, Ricom will not guess.</span></div>}
      {suggestions.length > 1 && <div className="admin-alternatives">{suggestions.slice(1).map(item => <div key={item.ruleType+item.direction}><strong>{labels[item.ruleType]} · {item.direction}</strong><span>{item.percent}% · {item.resolved} resolved signals</span></div>)}</div>}
      <p className="billing-footnote">Recommendations rank historical follow-through only. They do not account for contract payout, spread, slippage, fees, volatility regime changes or execution quality and must not be treated as profitable-trade predictions.</p>
    </section>
    <div className="admin-updated">Metrics refresh every 20 seconds · Last successful update: {metrics.updated_at ? new Date(metrics.updated_at).toLocaleTimeString() : 'not yet available'}</div>
  </section>
}
