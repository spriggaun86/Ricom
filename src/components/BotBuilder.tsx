import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Bot, CircleDollarSign, GitBranch, Info, Layers3, Pause, Play, Save, ShieldCheck, SlidersHorizontal, Square, Workflow } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { getLastDigit } from '../lib/lastDigitAnalyzer'
import './BotBuilder.css'

type Props = { ticks: number[]; decimals: number; marketName: string; marketSymbol: string; feedFresh: boolean; isAdmin: boolean }
type Contract = 'DIGITMATCH' | 'DIGITDIFF' | 'DIGITOVER' | 'DIGITUNDER'
type Account = { id: string; mode: 'demo' | 'real'; currency: string; balance: number }
type Trade = { id: string; mode: string; symbol: string; contract_type: string; stake: number; status: string; profit: number | null; note: string | null; created_at?: string }
type Status = { accounts: Account[]; trades: Trade[]; tradingOn: boolean; liveOn: boolean; maxStake: number; maxDailyLoss: number; maxDailyTrades?: number; problem?: string }
type BotConfig = { id: string; name: string; contract: Contract; barrier: number; window: number; comparison: 'below' | 'above'; threshold: number; stake: number; duration: number; dailyLoss: number; maxTrades: number; maxLossStreak: number; market: string; symbol: string; confirmations: number }
const STORAGE_KEY = 'ricom.hl-pro.saved.v2'
const contractName: Record<Contract, string> = { DIGITMATCH: 'Matches', DIGITDIFF: 'Differs', DIGITOVER: 'Over', DIGITUNDER: 'Under' }
const windows = [25, 50, 100, 250, 500]
const safeMessage = (error: unknown) => error instanceof Error ? error.message : 'The trading service is temporarily unavailable.'
async function tradeCall<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('The trading service is temporarily unavailable.')
  const { data, error } = await supabase.functions.invoke('deriv-trade', { body })
  if (error) throw new Error('Deriv did not respond. Check the account connection and try again.')
  if (data?.error) throw new Error(String(data.error))
  return data as T
}
function readSaved(): BotConfig[] {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(value) ? value.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string').slice(0, 12) : []
  } catch { return [] }
}
function digitEvent(digit: number, contract: Contract, barrier: number) {
  if (contract === 'DIGITMATCH') return digit === barrier
  if (contract === 'DIGITDIFF') return digit !== barrier
  if (contract === 'DIGITOVER') return digit > barrier
  return digit < barrier
}
function eventShare(digits: number[], contract: Contract, barrier: number) {
  return digits.length ? digits.filter(digit => digitEvent(digit, contract, barrier)).length / digits.length * 100 : 0
}

export default function BotBuilder({ ticks, decimals, marketName, marketSymbol, feedFresh, isAdmin }: Props) {
  const [name, setName] = useState('HL Pro 2.2 · Adaptive')
  const [accountId, setAccountId] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [statusBusy, setStatusBusy] = useState(true)
  const [contract, setContract] = useState<Contract>('DIGITOVER')
  const [barrier, setBarrier] = useState(5)
  const [windowSize, setWindowSize] = useState(50)
  const [comparison, setComparison] = useState<'below' | 'above'>('below')
  const [threshold, setThreshold] = useState(35)
  const [stake, setStake] = useState('0.35')
  const [duration, setDuration] = useState('5')
  const [confirmations, setConfirmations] = useState('2')
  const [barrierOffset, setBarrierOffset] = useState('1')
  const [dailyLoss, setDailyLoss] = useState('5')
  const [maxTrades, setMaxTrades] = useState('10')
  const [maxLossStreak, setMaxLossStreak] = useState('3')
  const [savedBots, setSavedBots] = useState<BotConfig[]>(readSaved)
  const [message, setMessage] = useState('Connect Deriv and select a demo account to begin.')
  const [running, setRunning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [liveConfirm, setLiveConfirm] = useState('')
  const [lastSignal, setLastSignal] = useState('WAITING FOR TICKS')
  const [eventLog, setEventLog] = useState<string[]>([])
  const [report, setReport] = useState<{samples:number;matches:number;latestShare:number;currentCondition:boolean}|null>(null)
  const processedLength = useRef(0)
  const previousTick = useRef<number | null>(null)
  const upStreak = useRef(0)
  const downStreak = useRef(0)
  const inFlight = useRef(false)
  const lastOrderAt = useRef(0)

  const refresh = useCallback(async () => {
    const next = await tradeCall<Status>({ action: 'status' })
    setStatus(next)
    setAccountId(current => current || next.accounts.find(account => account.mode === 'demo')?.id || '')
    return next
  }, [])
  useEffect(() => {
    let active = true
    refresh().catch(error => { if (active) setMessage(safeMessage(error)) }).finally(() => { if (active) setStatusBusy(false) })
    return () => { active = false }
  }, [refresh])
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => { refresh().catch(() => {}) }, 5000)
    return () => window.clearInterval(timer)
  }, [running, refresh])

  const account = status?.accounts.find(item => item.id === accountId)
  const isLive = account?.mode === 'real'
  const digits = useMemo(() => ticks.filter(Number.isFinite).slice(-500).map(value => getLastDigit(value, decimals)).filter((value): value is number => value !== null), [ticks, decimals])
  const recentDigits = digits.slice(-windowSize)
  const currentShare = eventShare(recentDigits, contract, barrier)
  const currentCondition = recentDigits.length === windowSize && (comparison === 'below' ? currentShare <= threshold : currentShare >= threshold)
  const valid = name.trim().length > 0 && Number(stake) >= 0.35 && Number(stake) <= (status?.maxStake ?? 1) && Number.isFinite(Number(stake)) && Number(duration) >= 1 && Number(duration) <= 60 && Number.isInteger(Number(duration)) && Number(confirmations) >= 1 && Number(confirmations) <= 10 && Number.isInteger(Number(confirmations)) && Number(dailyLoss) > 0 && Number(dailyLoss) <= (status?.maxDailyLoss ?? 5) && Number(maxTrades) >= 1 && Number(maxTrades) <= (status?.maxDailyTrades ?? 20) && Number.isInteger(Number(maxTrades)) && Number(maxLossStreak) >= 1 && Number(maxLossStreak) <= 10 && Number.isInteger(Number(maxLossStreak))
  const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0)
  const todayTrades = (status?.trades ?? []).filter(item => item.created_at && Date.parse(item.created_at) >= todayStart.getTime() && (!account || item.mode === account.mode)).length
  const openTrades = (status?.trades ?? []).filter(item => ['open','pending','unknown'].includes(item.status)).length
  const recentSettled = (status?.trades ?? []).filter(item => item.status === 'settled').slice(0, Number(maxLossStreak))
  const lossStreak = recentSettled.length === Number(maxLossStreak) && recentSettled.every(item => Number(item.profit ?? 0) <= 0)
  const realisedLoss = (status?.trades ?? []).filter(item => item.created_at && Date.parse(item.created_at) >= todayStart.getTime() && item.status === 'settled' && Number(item.profit ?? 0) < 0).reduce((sum, item) => sum + Math.abs(Number(item.profit)), 0)
  const riskStop = todayTrades >= Number(maxTrades) || lossStreak || realisedLoss >= Number(dailyLoss)
  const feedReady = feedFresh && ticks.length >= 2
  const addLog = useCallback((line: string) => setEventLog(current => [new Date().toLocaleTimeString() + ' · ' + line, ...current].slice(0, 12)), [])

  const config = (): BotConfig => ({ id: crypto.randomUUID(), name: name.trim().slice(0, 60), contract, barrier, window: windowSize, comparison, threshold, stake: Number(stake), duration: Number(duration), dailyLoss: Number(dailyLoss), maxTrades: Number(maxTrades), maxLossStreak: Number(maxLossStreak), market: marketName, symbol: marketSymbol, confirmations: Number(confirmations) })
  const saveBot = () => {
    if (!valid) { setMessage('Check the stake, duration and risk limits.'); return }
    const updated = [config(), ...savedBots].slice(0, 12)
    setSavedBots(updated)
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); setMessage('Bot configuration saved.') } catch { setMessage('Could not save this configuration in the browser.') }
  }
  const loadBot = (bot: BotConfig) => {
    setName(bot.name); setContract(bot.contract); setBarrier(bot.barrier); setWindowSize(bot.window); setComparison(bot.comparison); setThreshold(bot.threshold)
    setStake(String(bot.stake)); setDuration(String(bot.duration)); setDailyLoss(String(bot.dailyLoss)); setMaxTrades(String(bot.maxTrades)); setMaxLossStreak(String(bot.maxLossStreak)); setConfirmations(String(bot.confirmations ?? 2)); setBarrierOffset('1')
    setMessage('Loaded ' + bot.name); setReport(null)
  }
  const testRule = () => {
    if (!valid || digits.length < windowSize) { setMessage('Collect enough fresh market ticks and check the settings first.'); return }
    let matches = 0, samples = 0
    for (let index = windowSize; index <= digits.length; index += 1) {
      const share = eventShare(digits.slice(index - windowSize, index), contract, barrier)
      if (comparison === 'below' ? share <= threshold : share >= threshold) matches += 1
      samples += 1
    }
    setReport({ samples, matches, latestShare: currentShare, currentCondition })
    setMessage('Historical rule check complete. No orders were placed.')
  }

  const placeSignalOrder = useCallback(async (direction: 'rise' | 'fall') => {
    if (!account || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    const contractType = direction === 'rise' ? 'CALL' : 'PUT'
    try {
      const order = { accountId: account.id, symbol: marketSymbol, stake: Number(stake), duration: Number(duration), durationUnit: 't', barrier: '+' + barrierOffset, maxTrades: Number(maxTrades), dailyLoss: Number(dailyLoss), maxLossStreak: Number(maxLossStreak), automated: true }
      const quote = await tradeCall<{ payout: number; price: number; currency: string }>({ action: 'quote', ...order, contractType })
      const result = await tradeCall<{ ok: boolean; contractId: number }>({ action: 'buy', ...order, contractType, requestId: crypto.randomUUID(), minPayout: quote.payout * 0.98, confirm: isLive ? 'LIVE' : undefined })
      const label = direction === 'rise' ? 'RISE' : 'FALL'
      setLastSignal(label + ' · CONTRACT PURCHASED')
      setMessage('Deriv confirmed the ' + label + ' contract. Contract #' + result.contractId)
      addLog(label + ' signal · ' + Number(stake).toFixed(2) + ' ' + account.currency + ' · Deriv contract #' + result.contractId)
      await refresh()
    } catch (error) {
      setRunning(false)
      setLastSignal('EXECUTION HALTED')
      setMessage(safeMessage(error))
      addLog('Execution stopped · ' + safeMessage(error))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }, [account, addLog, duration, isLive, marketSymbol, refresh, stake])

  useEffect(() => {
    if (!running || !feedReady || !account || busy || riskStop) return
    if (isLive && liveConfirm !== 'LIVE') { setRunning(false); setMessage('Live automation requires typing LIVE before starting.'); return }
    if (processedLength.current === 0) {
      processedLength.current = ticks.length
      previousTick.current = ticks[ticks.length - 1] ?? null
      return
    }
    if (ticks.length <= processedLength.current) return
    processedLength.current = ticks.length
    const current = ticks[ticks.length - 1]
    const previous = previousTick.current
    previousTick.current = current
    if (previous === null || !Number.isFinite(current) || !Number.isFinite(previous)) return
    if (current > previous) { upStreak.current += 1; downStreak.current = 0 }
    else if (current < previous) { downStreak.current += 1; upStreak.current = 0 }
    else { upStreak.current = 0; downStreak.current = 0 }
    const needed = Number(confirmations)
    if (upStreak.current >= needed || downStreak.current >= needed) {
      const direction = upStreak.current >= needed ? 'rise' : 'fall'
      upStreak.current = 0; downStreak.current = 0
      if (inFlight.current || openTrades > 0 || Date.now() - lastOrderAt.current < 5000) return
      if (todayTrades >= Number(maxTrades) || lossStreak || realisedLoss >= Number(dailyLoss)) {
        setRunning(false); setMessage('Risk limit reached. Automation stopped.'); addLog('Risk guard stopped the bot.'); return
      }
      lastOrderAt.current = Date.now()
      setLastSignal(direction === 'rise' ? 'RISING · CONFIRMED' : 'FALLING · CONFIRMED')
      addLog((direction === 'rise' ? 'Rising' : 'Falling') + ' tick streak confirmed (' + needed + ').')
      void placeSignalOrder(direction)
    } else {
      setLastSignal(upStreak.current ? 'RISING · ' + upStreak.current + '/' + needed : downStreak.current ? 'FALLING · ' + downStreak.current + '/' + needed : 'FLAT · WAIT')
    }
  }, [account, addLog, busy, confirmations, dailyLoss, feedReady, isLive, liveConfirm, lossStreak, maxTrades, openTrades, placeSignalOrder, realisedLoss, riskStop, running, ticks])

  const start = () => {
    if (!account) { setMessage('Connect Deriv and select an account first.'); return }
    if (!status?.tradingOn) { setMessage('Trading is currently disabled by the platform safety control.'); return }
    if (isLive && (!status.liveOn || liveConfirm !== 'LIVE')) { setMessage('Live trading is disabled or LIVE confirmation is missing.'); return }
    if (!valid || !feedReady) { setMessage('Select a fresh feed and valid stake and risk limits before starting.'); return }
    if (riskStop) { setMessage('A risk limit is already reached. Refresh the account and review trade history.'); return }
    processedLength.current = ticks.length
    previousTick.current = ticks[ticks.length - 1] ?? null
    upStreak.current = 0; downStreak.current = 0
    setLastSignal('SCANNING · WAITING FOR CONFIRMATION')
    setRunning(true)
    setMessage(isLive ? 'Live automation armed. New confirmed signals may purchase real-money contracts.' : 'Demo automation running. Waiting for a confirmed tick streak.')
    addLog((isLive ? 'LIVE' : 'DEMO') + ' bot started on ' + marketSymbol)
  }
  const stop = () => { setRunning(false); setLastSignal('STOPPED'); setMessage('Bot stopped. Any already-submitted Deriv order may still settle.'); addLog('Bot stopped by user.') }

  return (
    <section className="panel bot-builder-panel hl-pro-panel">
      <div className="panel-heading bot-builder-heading">
        <div><div className="panel-kicker">RICOM AUTOMATION · HL PRO 2.2 ENGINE</div><h2>Automated trading</h2><p className="bot-builder-subtitle">Live Deriv ticks · configurable stake · guarded contract execution</p></div>
        <span className="bot-builder-status"><Workflow size={13}/> {running ? 'ENGINE RUNNING' : 'ENGINE STOPPED'}</span>
      </div>
      <div className="hl-pro-summary">
        <div><small>MARKET</small><strong>{marketName}</strong><span>{marketSymbol} · {feedFresh ? 'LIVE FEED' : 'FEED OFFLINE'}</span></div>
        <div><small>SELECTED ACCOUNT</small><strong>{account ? (isLive ? 'REAL ACCOUNT' : 'DEMO ACCOUNT') : 'NOT CONNECTED'}</strong><span>{account ? account.balance.toFixed(2) + ' ' + account.currency : 'Connect Deriv in Settings'}</span></div>
        <div><small>BOT STATUS</small><strong className={running ? 'positive-text' : ''}>{running ? 'ACTIVE' : 'STOPPED'}</strong><span>{lastSignal}</span></div>
      </div>
      <div className="hl-pro-layout">
        <div className="bot-block-workspace">
          <div className="bot-workspace-head"><div><Layers3 size={15}/><strong>HL PRO STRATEGY PARAMETERS</strong></div><span>Tick-direction engine</span></div>
          <div className="hl-pro-fields">
            <label>BOT NAME<input value={name} maxLength={60} disabled={running} onChange={event => setName(event.target.value)}/></label>
            <label>DERIV ACCOUNT<select value={accountId} disabled={running || statusBusy} onChange={event => setAccountId(event.target.value)}><option value="">Select account</option>{status?.accounts.map(item=><option key={item.id} value={item.id}>{item.mode.toUpperCase()} · {item.balance.toFixed(2)} {item.currency} · {item.id}</option>)}</select></label>
            <label>STAKE PER CONTRACT<input type="number" min="0.35" max={status?.maxStake ?? 1} step="0.01" value={stake} disabled={running} onChange={event=>setStake(event.target.value)}/><small>Platform cap: {status?.maxStake ?? '—'} {account?.currency ?? ''}</small></label>
            <label>DURATION<input type="number" min="1" max="60" step="1" value={duration} disabled={running} onChange={event=>setDuration(event.target.value)}/><small>Ticks · HL Pro default is 5</small></label>
            <label>RELATIVE BARRIER<input type="number" min="0.01" max="10" step="0.01" value={barrierOffset} disabled={running} onChange={event=>setBarrierOffset(event.target.value)}/><small>Original XML uses +1.00</small></label>
            <label>CONFIRMATION STREAK<select value={confirmations} disabled={running} onChange={event=>setConfirmations(event.target.value)}>{[1,2,3,4,5].map(value=><option key={value} value={value}>{value} consecutive ticks</option>)}</select></label>
            <label>MAX CONTRACTS / DAY<input type="number" min="1" max="100" step="1" value={maxTrades} disabled={running} onChange={event=>setMaxTrades(event.target.value)}/></label>
            <label>DAILY LOSS STOP<input type="number" min="0.01" max={status?.maxDailyLoss ?? 5} step="0.01" value={dailyLoss} disabled={running} onChange={event=>setDailyLoss(event.target.value)}/><small>Cannot exceed platform cap {status?.maxDailyLoss ?? '—'}</small></label>
            <label>STOP AFTER CONSECUTIVE LOSSES<input type="number" min="1" max="10" step="1" value={maxLossStreak} disabled={running} onChange={event=>setMaxLossStreak(event.target.value)}/></label>
          </div>
          <div className="hl-pro-explain"><GitBranch size={15}/><div><strong>How HL Pro is adapted</strong><p>Reads each new tick, tracks consecutive rises and falls, waits for your confirmation count, then buys one matching Rise or Fall contract. Your XML bought both directions for each signal; this version avoids automatically doubling the stake on every signal. It does not predict the next tick.</p></div></div>
          <div className="hl-pro-controls">
            <button type="button" className="bot-primary-action" disabled={running || busy || statusBusy || !valid || !feedReady || !account} onClick={start}><Play size={15}/> Start automation</button>
            <button type="button" className="bot-secondary-action" disabled={!running} onClick={stop}><Square size={14}/> Stop</button>
            <button type="button" className="bot-secondary-action" disabled={busy} onClick={()=>refresh().catch(error=>setMessage(safeMessage(error)))}>Refresh account</button>
          </div>
          {isLive && <label className="hl-pro-live-confirm">LIVE ACCOUNT CONFIRMATION<input value={liveConfirm} disabled={running} onChange={event=>setLiveConfirm(event.target.value.toUpperCase())} placeholder="Type LIVE to enable real-money automation"/></label>}
          <div className="bot-builder-message" role="status">{message}</div>
        </div>
        <aside className="bot-builder-sidebar">
          <div className="bot-live-check"><div className="bot-live-check-head"><span>LIVE MARKET MONITOR</span><span className={feedReady?'is-live':''}>{feedReady?'LIVE':'STALE / OFFLINE'}</span></div><strong>{lastSignal}</strong><small>{ticks.length.toLocaleString()} tick observations received · {marketSymbol}</small><div className={running?'bot-condition-status matched':'bot-condition-status'}>{running?'Engine is monitoring new ticks':'Start the engine to monitor the next tick'}</div></div>
          <div className="bot-report-card"><span>RISK MONITOR</span><div><strong>{todayTrades}</strong><small>contracts today</small></div><p>{openTrades} open or unresolved · {realisedLoss.toFixed(2)} {account?.currency ?? ''} realised losses today.</p><small>Platform daily loss cap: {status?.maxDailyLoss ?? '—'} {account?.currency ?? ''}.</small></div>
          <div className="bot-action-card"><h3>RULE RESEARCH</h3><p>Optional digit-frequency filter. This filter describes historical sample frequency; it is not a probability forecast.</p>
            <div className="hl-pro-fields compact"><label>DIGIT CONTRACT<select value={contract} disabled={running} onChange={event=>{setContract(event.target.value as Contract);setReport(null)}}>{Object.entries(contractName).map(([key,value])=><option key={key} value={key}>{value}</option>)}</select></label><label>BARRIER / DIGIT<select value={barrier} disabled={running} onChange={event=>{setBarrier(Number(event.target.value));setReport(null)}}>{Array.from({length:10},(_,digit)=><option key={digit} value={digit}>{digit}</option>)}</select></label><label>WINDOW<select value={windowSize} disabled={running} onChange={event=>{setWindowSize(Number(event.target.value));setReport(null)}}>{windows.map(size=><option key={size} value={size}>{size} ticks</option>)}</select></label><label>SHARE THRESHOLD (%)<input type="number" min="0" max="100" value={threshold} disabled={running} onChange={event=>setThreshold(Math.max(0,Math.min(100,Number(event.target.value))))}/></label></div>
            <div className="hl-pro-inline"><select value={comparison} disabled={running} onChange={event=>setComparison(event.target.value as 'below'|'above')}><option value="below">At or below</option><option value="above">At or above</option></select><strong>{currentShare.toFixed(1)}%</strong><span>observed {contractName[contract]} {barrier}</span></div>
            <button type="button" className="bot-secondary-action" disabled={!feedReady || digits.length < windowSize || running} onClick={testRule}><Activity size={14}/> Test digit filter</button>
            {report&&<p>{report.matches}/{report.samples} rolling windows matched ({report.samples?(report.matches/report.samples*100).toFixed(1):'0.0'}%). No orders simulated.</p>}
          </div>
          {isAdmin && <div className="bot-report-card hl-admin-diagnostics"><span><ShieldCheck size={12}/> ADMIN ENGINE DIAGNOSTICS</span><p>Up streak: {upStreak.current} · Down streak: {downStreak.current}</p><p>Feed: {feedFresh?'fresh':'not fresh'} · Orders in flight: {inFlight.current?'yes':'no'}</p><p>Account permission: {status?.tradingOn?'trading enabled':'trading disabled'} · Live permission: {status?.liveOn?'enabled':'disabled'}</p><p>Server max stake: {status?.maxStake ?? '—'} · Server daily loss: {status?.maxDailyLoss ?? '—'} · Server daily trades: {status?.maxDailyTrades ?? 20}</p></div>}
        </aside>
      </div>
      <div className="bot-saved-section"><div className="bot-saved-heading"><h3><Bot size={15}/> SAVED BOT CONFIGURATIONS</h3><span>{savedBots.length} / 12</span></div>
        {savedBots.length ? <div className="bot-saved-list">{savedBots.map(bot=><div className="bot-saved-row" key={bot.id}><div><strong>{bot.name}</strong><small>{bot.market} · {bot.stake} stake · {bot.confirmations} confirmations</small></div><button type="button" disabled={running} onClick={()=>loadBot(bot)}>Load</button><button type="button" className="bot-delete" disabled={running} onClick={()=>{const updated=savedBots.filter(item=>item.id!==bot.id);setSavedBots(updated);try{window.localStorage.setItem(STORAGE_KEY,JSON.stringify(updated))}catch{}}} aria-label={'Delete '+bot.name}>×</button></div>)}</div> : <p className="bot-empty">No saved bots yet.</p>}
      </div>
      <div className="hl-pro-log"><div className="bot-saved-heading"><h3>EXECUTION JOURNAL</h3><span>{eventLog.length} recent events</span></div>{eventLog.length?eventLog.map((item,index)=><p key={index}>{item}</p>):<p>Waiting for the engine to start.</p>}</div>
      <div className="bot-risk-note"><Info size={15}/><p>Trading can lose the full stake. Demo mode is selected by default. Live automation requires an explicit LIVE confirmation and remains subject to Deriv permissions and Ricom server risk controls. No strategy guarantees profit.</p></div>
    </section>
  )
}
