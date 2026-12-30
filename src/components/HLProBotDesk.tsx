import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, AlertTriangle, Bot, CircleStop, Play, RefreshCw, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './HLProBotDesk.css'

type Account = { id: string; mode: 'demo' | 'real'; currency: string; balance: number }
type Trade = { id: string; mode: string; symbol: string; contract_type: string; stake: number; status: string; profit: number | null; note: string | null; created_at?: string }
type BrokerStatus = { accounts: Account[]; trades: Trade[]; tradingOn: boolean; liveOn: boolean; maxStake: number; maxDailyLoss: number }
type Direction = 'CALL' | 'PUT'
type JournalItem = { id: string; time: string; kind: 'info' | 'signal' | 'order' | 'error'; message: string }

async function derivCall<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Trading service is unavailable. Sign in and try again.')
  const { data, error } = await supabase.functions.invoke('deriv-trade', { body })
  if (error || data?.error) throw new Error(typeof data?.error === 'string' ? data.error : 'Deriv could not complete the request.')
  return data as T
}

function directionLabel(direction: Direction) { return direction === 'CALL' ? 'HIGHER · RISE' : 'LOWER · FALL' }

type ImportedBot = { name: string; symbol: string; stake: number; duration: number; barrier: number; confirmations: number; pairedOrders: boolean; warnings: string[] }

function parseDerivBotXml(xml: string, fileName: string): ImportedBot {
  if (!xml.trim() || xml.length > 1_000_000) throw new Error('XML file is empty or larger than the 1 MB import limit.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid Blockly XML.')
  const blocks = Array.from(doc.getElementsByTagName('block'))
  const hasType = (type: string) => blocks.some(block => block.getAttribute('type') === type)
  if (!hasType('trade_definition') || !hasType('before_purchase') || !hasType('after_purchase')) {
    throw new Error('This XML is missing the Deriv Bot trade, before-purchase or after-purchase structure.')
  }
  const readNumber = (variableName: string, fallback: number) => {
    const assignments = blocks.filter(block => block.getAttribute('type') === 'variables_set')
    for (const assignment of assignments) {
      const variable = assignment.querySelector('field[name="VAR"]')
      if (variable?.textContent?.trim() !== variableName) continue
      const number = assignment.querySelector('value block[type="math_number"] field[name="NUM"]')
      const value = Number(number?.textContent)
      if (Number.isFinite(value)) return value
    }
    return fallback
  }
  const symbolField = Array.from(doc.getElementsByTagName('field')).find(field => field.getAttribute('name') === 'SYMBOL_LIST')
  const symbol = symbolField?.textContent?.trim() || 'Use selected Ricom market'
  const stake = readNumber('Stake per trade', 0.35)
  const duration = readNumber('Duration (ticks)', 5)
  const barrier = readNumber('Pair barrier offset', 1)
  const confirmations = readNumber('Required Confirmation', 1)
  if (stake < 0.35 || stake > 100 || duration < 1 || duration > 60 || barrier <= 0 || barrier > 100 || confirmations < 1 || confirmations > 10) {
    throw new Error('The XML contains stake, duration, barrier or confirmation values outside Ricom’s supported safety limits.')
  }
  const pairedOrders = blocks.filter(block => block.getAttribute('type') === 'purchase').length > 1
  const warnings: string[] = []
  if (pairedOrders) warnings.push('Your XML requests both CALL and PUT after a confirmation. Ricom imports the signal rule but runs one directional demo contract per confirmed streak to avoid automatically opening opposing contracts.')
  const badPreviousAssignment = blocks.some(block => {
    if (block.getAttribute('type') !== 'variables_set') return false
    const variable = block.querySelector('field[name="VAR"]')?.textContent?.trim()
    const nested = block.querySelector('value block[type="variables_get"] field[name="VAR"]')?.textContent?.trim()
    return variable === 'Previous Tick' && nested === 'HL PRO Signal'
  })
  if (badPreviousAssignment) warnings.push('The source XML appears to assign the text signal to “Previous Tick” in a later branch. Ricom’s runner compares numeric tick prices directly and does not carry that XML assignment bug across.')
  return { name: fileName.replace(/\\.xml$/i, '') || 'Imported Deriv bot', symbol, stake, duration, barrier, confirmations, pairedOrders, warnings }
}

export default function HLProBotDesk({ ticks, tickRevision, marketName, marketSymbol, feedFresh, hasProAccess, isAdmin }: {
  ticks: number[]; tickRevision: number; marketName: string; marketSymbol: string; feedFresh: boolean; hasProAccess: boolean; isAdmin: boolean
}) {
  const [status, setStatus] = useState<BrokerStatus | null>(null)
  const [accountId, setAccountId] = useState('')
  const [stake, setStake] = useState('0.35')
  const [barrierOffset, setBarrierOffset] = useState('1')
  const [duration, setDuration] = useState('5')
  const [confirmations, setConfirmations] = useState('1')
  const [importedBot, setImportedBot] = useState<ImportedBot | null>(null)
  const [importMessage, setImportMessage] = useState('Choose a Deriv Bot XML file to import its supported settings.')
  const [maxTrades, setMaxTrades] = useState('5')
  const [maxLoss, setMaxLoss] = useState('3')
  const [running, setRunning] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('Connect Deriv and load a fresh market feed to prepare the demo bot.')
  const [journal, setJournal] = useState<JournalItem[]>([])
  const [sessionTrades, setSessionTrades] = useState(0)
  const [sessionPnl, setSessionPnl] = useState(0)
  const [lastSignal, setLastSignal] = useState('WAITING')
  const [streak, setStreak] = useState({ direction: 'flat', count: 0 })
  const processedTick = useRef<number>(0)
  const lastObservedDirection = useRef<'up' | 'down' | 'flat'>('flat')
  const lastStreakCount = useRef(0)
  const sessionStartedAt = useRef<string | null>(null)
  const inFlight = useRef(false)
  const runActive = useRef(false)
  const tradedThisStreak = useRef(false)
  const mounted = useRef(true)

  const importXmlFile = async (file?: File) => {
    if (!file) return
    try {
      if (!file.name.toLowerCase().endsWith('.xml')) throw new Error('Select a .xml Deriv Bot file.')
      const parsed = parseDerivBotXml(await file.text(), file.name)
      setImportedBot(parsed)
      setStake(String(parsed.stake))
      setDuration(String(parsed.duration))
      setBarrierOffset(String(parsed.barrier))
      setConfirmations(String(parsed.confirmations))
      setImportMessage('Imported ' + file.name + '. Review the settings, then start the demo runner.')
      setLastSignal('IMPORTED · READY TO REVIEW')
      addLog('info', 'Imported ' + file.name + ' · ' + parsed.symbol + ' · stake ' + parsed.stake + ' · ' + parsed.duration + ' ticks.')
    } catch (error) {
      setImportedBot(null)
      setImportMessage(error instanceof Error ? error.message : 'Could not import this XML file.')
    }
  }

  const addLog = useCallback((kind: JournalItem['kind'], text: string) => {
    setJournal(current => [{ id: crypto.randomUUID(), time: new Date().toLocaleTimeString(), kind, message: text }, ...current].slice(0, 30))
  }, [])

  const refresh = useCallback(async () => {
    const next = await derivCall<BrokerStatus>({ action: 'status' })
    if (!mounted.current) return
    setStatus(next)
    const settled = (next.trades || []).filter(t => t.mode === 'demo' && t.status === 'settled' && sessionStartedAt.current && t.created_at && t.created_at >= sessionStartedAt.current)
    setSessionPnl(settled.reduce((sum, trade) => sum + Number(trade.profit || 0), 0))
  }, [])

  useEffect(() => {
    mounted.current = true
    void refresh().catch(error => setMessage(error instanceof Error ? error.message : 'Could not connect to Deriv.'))
    const timer = window.setInterval(() => { void refresh().catch(() => {}) }, 20000)
    return () => { mounted.current = false; window.clearInterval(timer) }
  }, [refresh])

  const demoAccounts = status?.accounts.filter(account => account.mode === 'demo') ?? []
  const demoAccount = demoAccounts.find(account => account.id === accountId) ?? demoAccounts[0] ?? null
  useEffect(() => { if (!accountId && demoAccounts[0]) setAccountId(demoAccounts[0].id) }, [accountId, demoAccounts])
  const latest = ticks.length ? ticks[ticks.length - 1] : null
  const validSettings = Number.isFinite(Number(stake)) && Number(stake) >= 0.35 &&
    Number.isInteger(Number(duration)) && Number(duration) >= 1 && Number(duration) <= 60 &&
    Number.isInteger(Number(confirmations)) && Number(confirmations) >= 1 && Number(confirmations) <= 10 &&
    Number.isInteger(Number(maxTrades)) && Number(maxTrades) >= 1 && Number(maxTrades) <= 20 &&
    Number.isFinite(Number(maxLoss)) && Number(maxLoss) > 0 && Number.isFinite(Number(barrierOffset)) && Number(barrierOffset) > 0 && Number(barrierOffset) <= 100
  const maxStake = status?.maxStake ?? 0
  const stakeAllowed = Number(stake) <= maxStake
  const importedSymbolMatches = !importedBot || !/^[A-Za-z0-9_]+$/.test(importedBot.symbol) || importedBot.symbol === marketSymbol
  const canStart = hasProAccess && Boolean(demoAccount) && status?.tradingOn === true && feedFresh && ticks.length >= 2 &&
    validSettings && stakeAllowed && importedSymbolMatches && !busy

  const marketStats = useMemo(() => {
    const sample = ticks.filter(Number.isFinite).slice(-100)
    let up = 0, down = 0, flat = 0
    for (let i = 1; i < sample.length; i++) {
      if (sample[i] > sample[i - 1]) up++
      else if (sample[i] < sample[i - 1]) down++
      else flat++
    }
    let direction = 'flat', count = 0
    for (let i = sample.length - 1; i > 0; i--) {
      const next = sample[i] > sample[i - 1] ? 'up' : sample[i] < sample[i - 1] ? 'down' : 'flat'
      if (next === 'flat') break
      if (direction === 'flat') direction = next
      if (next !== direction) break
      count++
    }
    return { sample: sample.length, up, down, flat, direction, count }
  }, [ticks])

  useEffect(() => {
    setStreak({ direction: marketStats.direction, count: marketStats.count })
  }, [marketStats.direction, marketStats.count])

  const stop = useCallback((reason: string) => {
    runActive.current = false
    setRunning(false)
    setMessage(reason)
    addLog('info', reason)
  }, [addLog])

  const placeDemoContract = useCallback(async (direction: Direction) => {
    if (!demoAccount || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    const order = {
      accountId: demoAccount.id,
      symbol: marketSymbol,
      stake: Number(stake),
      duration: Number(duration),
      durationUnit: 't' as const,
      barrier: '+' + String(Number(barrierOffset)),
    }
    try {
      addLog('signal', directionLabel(direction) + ' confirmed by consecutive live tick changes. One directional contract only; opposing entries are intentionally disabled.')
      const bought = await derivCall<{ payout: number; price: number; currency: string; contractId: number }>({
        action: 'buy', ...order, contractType: direction, requestId: crypto.randomUUID(),
        automated: true,
        maxTrades: Number(maxTrades),
        dailyLoss: Number(maxLoss),
        maxLossStreak: 2,
      })
      setSessionTrades(value => value + 1)
      setLastSignal(directionLabel(direction))
      setMessage('Demo contract purchased. Waiting for Deriv settlement.')
      addLog('order', 'DEMO ' + directionLabel(direction) + ' · ' + bought.price.toFixed(2) + ' ' + bought.currency + ' stake · barrier +' + barrierOffset + ' · payout ' + bought.payout.toFixed(2) + ' ' + bought.currency + ' · contract #' + bought.contractId)
      void refresh().catch(() => {})
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Demo order failed.'
      setMessage(reason)
      addLog('error', reason)
      stop('Automation paused after a Deriv response error. Review contract history before restarting.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }, [addLog, barrierOffset, demoAccount, duration, marketSymbol, maxLoss, maxTrades, refresh, stake, stop])

  useEffect(() => {
    if (running && (!hasProAccess || !feedFresh || !status?.tradingOn || !demoAccount)) {
      stop('Automation paused because access, Deriv execution or the live market feed is no longer available.')
      return
    }
    if (!running || !hasProAccess || !feedFresh || !status?.tradingOn || !demoAccount || ticks.length < 2) return
    const tick = ticks[ticks.length - 1]
    if (processedTick.current === tickRevision) return
    processedTick.current = tickRevision
    const previous = ticks[ticks.length - 2]
    if (tick === previous) {
      lastObservedDirection.current = 'flat'
      tradedThisStreak.current = false
      setLastSignal('FLAT · WAIT')
      return
    }
    const observedDirection = tick > previous ? 'up' : 'down'
    if (lastObservedDirection.current !== observedDirection || marketStats.count < lastStreakCount.current) tradedThisStreak.current = false
    lastObservedDirection.current = observedDirection
    lastStreakCount.current = marketStats.count
    const direction: Direction = observedDirection === 'up' ? 'CALL' : 'PUT'
    const count = marketStats.count
    if (count < Number(confirmations)) {
      setLastSignal(directionLabel(direction) + ' · CONFIRMING ' + count + '/' + confirmations)
      return
    }
    if (tradedThisStreak.current || inFlight.current) return
    if (sessionTrades >= Number(maxTrades)) { stop('Session contract limit reached. Automation stopped.'); return }
    if (sessionPnl <= -Math.abs(Number(maxLoss))) { stop('Session loss limit reached. Automation stopped.'); return }
    if (Number(stake) > maxStake) { stop('Stake exceeds the server-enforced maximum. Automation stopped.'); return }
    tradedThisStreak.current = true
    void placeDemoContract(direction)
  }, [running, hasProAccess, feedFresh, status?.tradingOn, demoAccount, ticks, tickRevision, marketStats.count, confirmations, sessionTrades, maxTrades, sessionPnl, maxLoss, stake, maxStake, placeDemoContract, stop])

  const start = () => {
    if (!canStart) {
      setMessage(!hasProAccess ? 'An active Pro plan or administrator access is required.' : !demoAccount ? 'No Deriv demo account found. Connect a demo account in Settings.' : !feedFresh ? 'Waiting for a fresh Deriv tick feed.' : !stakeAllowed ? 'Stake is above Ricom’s server-enforced maximum of ' + maxStake + '.' : !importedSymbolMatches ? 'Imported bot market ' + importedBot?.symbol + ' does not match the selected feed ' + marketSymbol + '. Switch to the imported market before starting.' : 'Check the bot settings and Deriv trading availability.')
      return
    }
    runActive.current = true
    processedTick.current = tickRevision
    lastObservedDirection.current = 'flat'
    lastStreakCount.current = 0
    tradedThisStreak.current = false
    sessionStartedAt.current = new Date().toISOString()
    setSessionTrades(0)
    setSessionPnl(0)
    setLastSignal('SCANNING')
    setRunning(true)
    setMessage('HL Pro signal scanner is running on the selected Deriv feed. Demo account only.')
    addLog('info', 'Bot started · ' + marketSymbol + ' · DEMO · stake ' + stake + ' · duration ' + duration + ' ticks.')
  }

  const upPct = marketStats.sample > 1 ? marketStats.up / (marketStats.sample - 1) * 100 : 0
  const downPct = marketStats.sample > 1 ? marketStats.down / (marketStats.sample - 1) * 100 : 0

  if (!hasProAccess) return <section className="panel hlpro-locked"><div className="hlpro-brand"><Bot size={22}/><div><span>RICOM AUTOMATION</span><h2>HL Pro · Automated trading</h2></div></div><ShieldCheck size={30}/><h3>Available with Ricom Pro</h3><p>Configure your stake, inspect live market signals and run the bot on a connected Deriv demo account.</p></section>

  return (
    <section className="panel hlpro-panel">
      <header className="hlpro-header"><div className="hlpro-brand"><div className="hlpro-brand-icon"><Bot size={21}/></div><div><span>RICOM AUTOMATION ENGINE {isAdmin ? '· ADMIN' : '· PRO'}</span><h2>HL Pro strategy desk</h2><small>Live Deriv data · tick confirmation · controlled demo execution</small></div></div><div className={'hlpro-run-state ' + (running ? 'running' : '')}><i/>{running ? 'BOT RUNNING' : 'BOT STOPPED'}</div></header>
      <div className="hlpro-account-strip"><div><Wallet size={16}/><span>EXECUTION ACCOUNT</span><strong>{demoAccount ? 'Deriv demo · ' + demoAccount.id : 'No demo account connected'}</strong></div><div><span>DEMO BALANCE</span><strong>{demoAccount ? demoAccount.balance.toFixed(2) + ' ' + demoAccount.currency : '—'}</strong></div><div><span>MARKET FEED</span><strong className={feedFresh ? 'hlpro-live' : 'hlpro-warn'}>{feedFresh ? 'LIVE · ' + marketSymbol : 'STALE / OFFLINE'}</strong></div><button type="button" onClick={() => void refresh().catch(() => setMessage('Could not refresh Deriv account status.'))} disabled={busy}><RefreshCw size={14}/> Sync</button></div>
      <div className="hlpro-account-picker"><label htmlFor="hlpro-demo-account">DEMO ACCOUNT</label><select id="hlpro-demo-account" value={demoAccount?.id || ''} disabled={running || busy} onChange={event => setAccountId(event.target.value)}><option value="">Choose a Deriv demo account</option>{demoAccounts.map(account => <option key={account.id} value={account.id}>{account.id} · {account.balance.toFixed(2)} {account.currency}</option>)}</select><small>Real accounts are intentionally excluded from automation.</small></div>
      <div className="hlpro-main-grid">
        <div className="hlpro-config">
          <div className="hlpro-section-title"><span>01 / STRATEGY PARAMETERS</span><small>HL PRO SIGNAL MODEL</small></div>
          <section className="hlpro-import-card">
            <div><strong>IMPORT DERIV BOT XML</strong><small>Load a Blockly / Deriv Bot file and map its supported settings into Ricom’s demo runner.</small></div>
            <label className="hlpro-import-button">Choose XML file<input type="file" accept=".xml,application/xml,text/xml" onChange={event => { void importXmlFile(event.target.files?.[0]); event.currentTarget.value = '' }}/></label>
            <p className="hlpro-import-message" role="status">{importMessage}</p>
            {importedBot && <div className="hlpro-import-summary"><strong>{importedBot.name}</strong><span>Source market: {importedBot.symbol}</span><span>{importedBot.stake} stake · {importedBot.duration} ticks · +{importedBot.barrier} barrier · {importedBot.confirmations} confirmation(s)</span>{importedBot.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</div>}
          </section>
          <div className="hlpro-fields">
            <label>STAKE PER CONTRACT <div className="hlpro-input"><span>{demoAccount?.currency || 'USD'}</span><input type="number" min="0.35" max={maxStake || 100} step="0.01" value={stake} onChange={e => setStake(e.target.value)} /></div></label>
            <label>CONTRACT DURATION <div className="hlpro-input"><input type="number" min="1" max="60" step="1" value={duration} onChange={e => setDuration(e.target.value)}/><span>ticks</span></div></label>
            <label>REQUIRED CONFIRMATION <div className="hlpro-input"><input type="number" min="1" max="10" step="1" value={confirmations} onChange={e => setConfirmations(e.target.value)}/><span>ticks</span></div></label>
            <label>PAIR BARRIER OFFSET <div className="hlpro-input"><span>+</span><input type="number" min="0.01" max="100" step="0.01" value={barrierOffset} onChange={e => setBarrierOffset(e.target.value)}/></div></label>
            <label>MAX CONTRACTS / SESSION <div className="hlpro-input"><input type="number" min="1" max="20" step="1" value={maxTrades} onChange={e => setMaxTrades(e.target.value)}/><span>orders</span></div></label>
            <label>SESSION LOSS STOP <div className="hlpro-input"><span>{demoAccount?.currency || 'USD'}</span><input type="number" min="0.01" step="0.01" value={maxLoss} onChange={e => setMaxLoss(e.target.value)}/></div></label>
          </div>
          <div className="hlpro-risk"><ShieldCheck size={16}/><p>Demo-only automation. The server enforces account access, maximum stake, daily trade count, daily loss exposure, one open automated contract and a two-loss stop. The session loss stop is an additional browser-side limit. No profit is guaranteed.</p></div>
          <div className="hlpro-actions"><button type="button" className="hlpro-start" disabled={running || busy || !validSettings} onClick={start}><Play size={16}/>{running ? 'RUNNING' : 'START DEMO BOT'}</button><button type="button" className="hlpro-stop" disabled={!running && !busy} onClick={() => stop('Bot stopped manually.')}><CircleStop size={16}/> STOP</button></div>
          <small className="hlpro-footnote">The bot runs only while this page is open. The XML requests both Higher and Lower, but Ricom uses one directional contract per confirmed streak. The server also enforces one open automated contract at a time. Live-money automation is disabled.</small>
        </div>
        <aside className="hlpro-monitor">
          <div className="hlpro-section-title"><span>02 / LIVE SIGNAL MONITOR</span><small>{marketName}</small></div>
          <div className="hlpro-signal"><span>CURRENT SIGNAL</span><strong>{lastSignal}</strong><small>{streak.count} consecutive {streak.direction} tick changes · {marketStats.sample} tick sample</small></div>
          <div className="hlpro-stats"><div><span><TrendingUp size={14}/> RISING TICKS</span><strong>{marketStats.up}</strong><small>{upPct.toFixed(1)}% of changes</small></div><div><span><TrendingDown size={14}/> FALLING TICKS</span><strong>{marketStats.down}</strong><small>{downPct.toFixed(1)}% of changes</small></div></div>
          <div className="hlpro-market-readout"><div><span>LAST QUOTE</span><strong>{latest === null ? '—' : latest.toFixed(5)}</strong></div><div><span>FLAT TICKS</span><strong>{marketStats.flat}</strong></div><div><span>SESSION CONTRACTS</span><strong>{sessionTrades} / {maxTrades}</strong></div><div><span>DAILY EXPOSURE CAP</span><strong>{status?.maxDailyLoss ?? '—'} {demoAccount?.currency || ''}</strong></div><div><span>SETTLED DEMO P/L</span><strong className={sessionPnl >= 0 ? 'hlpro-live' : 'hlpro-warn'}>{sessionPnl.toFixed(2)} {demoAccount?.currency || ''}</strong></div></div>
        </aside>
      </div>
      <section className="hlpro-journal"><div className="hlpro-section-title"><span>03 / EXECUTION JOURNAL</span><small>DERIV RESPONSE LOG</small></div>{journal.length ? journal.map(item => <div className={'hlpro-log ' + item.kind} key={item.id}><time>{item.time}</time><span>{item.kind.toUpperCase()}</span><p>{item.message}</p></div>) : <div className="hlpro-empty"><Activity size={18}/> Waiting for bot activity. Start the demo bot to see live analysis and execution events.</div>}</section>
      <div className="hlpro-footer"><span><AlertTriangle size={14}/> Demo account only · No live-money automation</span><span>{status?.tradingOn ? 'Deriv execution service enabled' : 'Deriv execution service disabled'}</span></div>
      {message && <div className="hlpro-message" role="status">{message}</div>}
    </section>
  )
}
