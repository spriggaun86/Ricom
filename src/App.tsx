import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Activity, ArrowLeft, ArrowDownRight, ArrowUpRight, BarChart3, BookOpen, Bot, Send, Sparkles,
  Check, ChevronDown, ChevronRight, CircleHelp, Code2,
  Crosshair, CreditCard, Download, FlaskConical, LayoutDashboard, Link2, LogOut, Menu, Play, Smartphone,
  Plus, Radio, Settings2, ShieldCheck, SlidersHorizontal, Trash2,
  TrendingUp, X, Zap, Square
} from 'lucide-react'
import { supabase } from './lib/supabase'
import { buildCandles, evaluateCandleStrategy, type CandleRule } from './lib/candleEngine'
import { GUEST_STRATEGIES_KEY, GUEST_TESTS_KEY, clearGuestData, loadGuestList, saveGuestList } from './lib/guestSession'
import MarketTimeline from './components/MarketTimeline'
import AdminConsole from './components/AdminConsole'
import CandleChart from './components/CandleChart'
import HistoricalBacktest from './components/HistoricalBacktest'
import PaperTradingDesk from './components/PaperTradingDesk'
import SafeDisconnectPanel from './components/SafeDisconnectPanel'
import DerivAccountConnection from './components/DerivAccountConnection'
import DerivTradingDesk from './components/DerivTradingDesk'
import LastDigitAnalyzer from './components/LastDigitAnalyzer'
import BotBuilder from './components/BotBuilder'
import HLProBotDesk from './components/HLProBotDesk'
import AssistantMarkdown from './components/AssistantMarkdown'

type Strategy = {
  id: string
  name: string
  market: string
  direction: 'rise' | 'fall'
  stake: number
  duration: number
  tickWindow: number
  threshold: number
  ruleType: CandleRule
  maxStake: number
  maxTestsPerSession: number
}
type TestRecord = {
  id: string
  strategyName: string
  ruleType: CandleRule
  marketSymbol: string
  sourceMode: 'demo' | 'live'
  direction: 'rise' | 'fall'
  threshold: number
  result: 'signal' | 'no-signal'
  directionalPercent: number
  movesChecked: number
  time: string
  createdAt: string
  tickValues: number[]
  evaluatedSignals: number
  resolvedSignals: number
  favorableSignals: number
}
const starter: Strategy = {
  id: 'draft', name: 'Momentum observation', market: 'Synthetic demo market',
  direction: 'rise', stake: 1, duration: 3, tickWindow: 10, threshold: 60, ruleType: 'ema-cross',
  maxStake: 5, maxTestsPerSession: 20,
}
const ruleMeta: Record<CandleRule,{label:string;description:string}> = {
'ema-cross':{label:'EMA 9/21 trend',description:'Compares 9-period and 21-period exponential averages.'},
'sma-cross':{label:'SMA 20/50 trend',description:'Compares 20-period and 50-period simple averages.'},
'rsi-reversal':{label:'RSI 14 reversal',description:'Flags extreme momentum below 30 or above 70; extremes are not reversal confirmation.'},
'macd-cross':{label:'MACD 12/26/9',description:'Compares the MACD line with its signal average.'},
'bollinger-reversal':{label:'Bollinger band reversal',description:'Flags closes at or beyond two-standard-deviation bands.'},
'stochastic-reversal':{label:'Stochastic 14',description:'Measures the close within the recent high-low range.'},
'breakout':{label:'20-candle range breakout',description:'Checks for a close outside the preceding 20-candle range.'},
'atr-breakout':{label:'ATR-buffered breakout',description:'Requires a range break with an ATR-based buffer.'},
'inside-bar':{label:'Inside-bar compression',description:'Finds a candle contained within the previous candle range.'},
'engulfing':{label:'Engulfing candle',description:'Looks for a candle body engulfing the previous opposite body.'},
'candle-streak':{label:'Three-candle momentum',description:'Checks for three consecutive candles closing in the selected direction.'},
'donchian-midline':{label:'Donchian channel bias',description:'Compares price with the midpoint of the preceding 20-candle channel.'},
}
const GUEST_TEST_LIMIT = 50
const MAX_TEST_OBSERVATIONS = 5000
const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const clampNum = (value: unknown, fallback: number, low: number, high: number) => isNum(value) ? Math.min(high, Math.max(low, value)) : fallback
// Guest data comes back from sessionStorage, so it is validated before it is trusted.
const normalizeGuestTest = (value: unknown): TestRecord | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.strategyName !== 'string' || typeof r.marketSymbol !== 'string' || typeof r.time !== 'string') return null
  if (!(r.ruleType as string in ruleMeta)) return null
  if (r.direction !== 'rise' && r.direction !== 'fall') return null
  if (r.result !== 'signal' && r.result !== 'no-signal') return null
  if (typeof r.createdAt !== 'string' || !Number.isFinite(Date.parse(r.createdAt))) return null
  if (!['threshold', 'directionalPercent', 'movesChecked', 'evaluatedSignals', 'resolvedSignals', 'favorableSignals'].every(key => isNum(r[key]))) return null
  if (!Array.isArray(r.tickValues) || !r.tickValues.every(isNum)) return null
  return { ...(r as unknown as TestRecord), sourceMode: r.sourceMode === 'live' ? 'live' : 'demo' }
}
const normalizeGuestStrategy = (value: unknown): Strategy | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const r = value as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id.startsWith('local-') || typeof r.name !== 'string' || !r.name.trim()) return null
  if (!(r.ruleType as string in ruleMeta)) return null
  return {
    id: r.id, name: r.name.slice(0, 80), market: typeof r.market === 'string' ? r.market : starter.market,
    direction: r.direction === 'fall' ? 'fall' : 'rise', ruleType: r.ruleType as CandleRule,
    stake: clampNum(r.stake, starter.stake, .1, 100), duration: clampNum(r.duration, starter.duration, 1, 10),
    tickWindow: clampNum(r.tickWindow, starter.tickWindow, 1, 1000), threshold: clampNum(r.threshold, starter.threshold, 0, 100),
    maxStake: clampNum(r.maxStake, starter.maxStake, .1, 100), maxTestsPerSession: clampNum(r.maxTestsPerSession, starter.maxTestsPerSession, 1, 100),
  }
}
const sampleTicks = Array.from({ length: 360 }, (_, i) => (100 + Math.sin(i / 6) * 2.1 + Math.sin(i / 17) * 1.2 + i * 0.012 + Math.sin(i * 1.7) * 0.18).toFixed(5)).join(', ')

export default function App() {
  const [session, setSession] = useState<any>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'reset' | 'recovery'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authMessage, setAuthMessage] = useState('')
  const [awaitingEmailOtp, setAwaitingEmailOtp] = useState(false)
  const [emailOtp, setEmailOtp] = useState('')
  const authDialogRef = useRef<HTMLDivElement>(null)
  const [activeTab, setActiveTab] = useState('Overview')
  const [strategy, setStrategy] = useState<Strategy>(starter)
  const [strategies, setStrategies] = useState<Strategy[]>(() => loadGuestList(GUEST_STRATEGIES_KEY, normalizeGuestStrategy))
  const [tests, setTests] = useState<TestRecord[]>(() => loadGuestList(GUEST_TESTS_KEY, normalizeGuestTest, GUEST_TEST_LIMIT))
  const [quoteFresh, setQuoteFresh] = useState(false)
  const wasSignedIn = useRef(false)
  const [historyHasMore, setHistoryHasMore] = useState(false)
  const [historyCursor, setHistoryCursor] = useState<{ createdAt: string; id: string } | null>(null)
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false)
  const [sessionTestCount, setSessionTestCount] = useState(0)
  const [tickSequence, setTickSequence] = useState(sampleTicks)
  const [runMode, setRunMode] = useState<'demo' | 'live'>('demo')
  const [marketTicks, setMarketTicks] = useState<number[]>([])
  const [marketTickRevision, setMarketTickRevision] = useState(0)
  const handleMarketTick = useCallback((tick: { quote: number; epoch: number }) => {
    setMarketTicks(current => [...current, tick.quote].slice(-500))
    setMarketTickRevision(current => current + 1)
  }, [])
  const [selectedMarket, setSelectedMarket] = useState({ symbol: '1HZ100V', name: 'Volatility 100 (1s) Index', decimals: 2 })
  const [running, setRunning] = useState(false)
  const [lastRunReport, setLastRunReport] = useState<{summary:string;signal:boolean;percent:number;resolved:number;favorable:number;signals:number;candles:number;observations:number;quality:string;indicator:string;changePercent:number;horizon:number}|null>(null)
  const [runMessage, setRunMessage] = useState('Ready to test a tick sequence')
  const [sessionStopped, setSessionStopped] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [safeDisconnectBlocked, setSafeDisconnectBlocked] = useState(true)
  const [subscription, setSubscription] = useState<any>(null)
  const [subscriptionLoading, setSubscriptionLoading] = useState(false)
  const [isAdmin, setIsAdmin] = useState(false)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantInput, setAssistantInput] = useState('')
  const [assistantBusy, setAssistantBusy] = useState(false)
  const [assistantMessages, setAssistantMessages] = useState<{ role: 'user' | 'assistant'; content: string }[]>([])
  const assistantMessagesEndRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (assistantOpen) assistantMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [assistantMessages, assistantBusy, assistantOpen])

  useEffect(() => {
    const callbackParams = new URLSearchParams(window.location.search)
    if (callbackParams.has('code') || callbackParams.has('error')) setActiveTab('Settings')
  }, [])

  useEffect(() => {
    if (!supabase) return
    // INITIAL_SESSION is emitted by supabase-js after its persisted session is loaded.
    // Using one source of truth avoids a late getSession() promise overwriting a newer
    // SIGNED_IN / TOKEN_REFRESHED event with a stale null session.
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next)
      // Arriving from a password-reset email: ask for the new password.
      if (event === 'PASSWORD_RECOVERY') { setAuthMode('recovery'); setAuthMessage(''); setAuthOpen(true) }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!authOpen) return
    const dialog = authDialogRef.current
    dialog?.querySelector<HTMLElement>('input:not(:disabled), button:not(:disabled)')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setAuthOpen(false); return }
      if (event.key !== 'Tab' || !dialog) return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), input:not(:disabled), [tabindex]:not([tabindex="-1"])'))
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [authOpen])

  // The owner lands on the trading screen; it is left again if the account signs out.
  useEffect(() => {
    setActiveTab(tab => {
      if (isAdmin && tab === 'Overview') return 'Live trading'
      if (!isAdmin && tab === 'Admin console') return 'Overview'
      if (!isAdmin && tab === 'Live trading' && !(subscription?.plan_code === 'pro' && subscription?.status === 'active' &&
        (!subscription.current_period_end || (Number.isFinite(Date.parse(subscription.current_period_end)) && Date.parse(subscription.current_period_end) > Date.now())))) return 'Overview'
      return tab
    })
  }, [isAdmin, subscription?.status])

  useEffect(() => {
    const client = supabase
    const userId = session?.user?.id
    if (!client || !userId) return
    let alive = true
    const heartbeat = () => { if (alive) void client.rpc('ricom_presence_heartbeat') }
    heartbeat()
    const timer = window.setInterval(heartbeat, 30000)
    const markOffline = () => { void client.rpc('ricom_presence_offline') }
    window.addEventListener('pagehide', markOffline)
    return () => {
      alive = false
      window.clearInterval(timer)
      window.removeEventListener('pagehide', markOffline)
      void client.rpc('ricom_presence_offline')
    }
  }, [session?.user?.id])

  useEffect(() => {
    if (!session || !awaitingEmailOtp) return
    setAwaitingEmailOtp(false)
    setEmailOtp('')
    setPassword('')
    setAuthOpen(false)
    setAuthMessage('Email confirmed. Your Ricom account is ready.')
  }, [session, awaitingEmailOtp])

  // On sign-out, drop the account's data. This must not run on first load, or it would wipe restored guest data.
  useEffect(() => {
    if (session?.user) { wasSignedIn.current = true; return }
    if (supabase && wasSignedIn.current) {
      wasSignedIn.current = false
      setTests([]); setStrategies([]); setStrategy(starter); setSessionTestCount(0); setHistoryHasMore(false); setHistoryCursor(null)
    }
  }, [session])

  // Guest tests and saved strategies live in sessionStorage; signed-in data is never written there.
  useEffect(() => { if (!session?.user) saveGuestList(GUEST_TESTS_KEY, tests, GUEST_TEST_LIMIT) }, [tests, session])
  useEffect(() => { if (!session?.user) saveGuestList(GUEST_STRATEGIES_KEY, strategies) }, [strategies, session])

  useEffect(() => {
    const client = supabase
    if (!client || !session?.user) { setSubscription(null); setSubscriptionLoading(false); setIsAdmin(false); return }
    let alive = true
    setSubscriptionLoading(true)
    void client.rpc('is_ricom_admin').then(({ data, error }) => {
      if (!alive) return
      setIsAdmin(!error && data === true)
    })
    void client.from('subscriptions')
      .select('plan_code,status,provider,current_period_end')
      .eq('user_id', session.user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setRunMessage(`Could not load subscription status: Please try again.`)
        setSubscription(data || null)
        setSubscriptionLoading(false)
      })
    return () => { alive = false }
  }, [session])

  useEffect(() => {
    const client = supabase
    if (!client || !session?.user) return
    let alive = true
    clearGuestData()
    setTests([])
    setStrategies([])
    setStrategy(starter)
    setHistoryHasMore(false)
    setHistoryCursor(null)
    setSessionTestCount(0)
    const loadTests = async () => {
      const { data, error } = await client.from('strategy_rule_tests').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100)
      if (!alive) return
      if (error) { setRunMessage(`Could not load test history: Please try again.`); return }
      setHistoryHasMore((data || []).length === 100)
      setHistoryCursor(data?.length ? { createdAt: data[data.length - 1].created_at, id: data[data.length - 1].id } : null)
      setTests((data || []).map((row: any) => ({ id: row.id, strategyName: row.strategy_name || 'Legacy test', ruleType: (row.rule_type || 'ema-cross') as CandleRule, marketSymbol: row.market_symbol || '—', sourceMode: row.source_mode === 'live' ? 'live' : 'demo', direction: row.direction, threshold: row.threshold, result: row.result, directionalPercent: row.matching_percent, movesChecked: row.moves_checked, time: new Date(row.created_at).toLocaleString(), createdAt: row.created_at, tickValues: row.tick_values, evaluatedSignals: row.evaluated_signals || 0, resolvedSignals: row.resolved_signals || 0, favorableSignals: row.favorable_signals || 0 })))
    }
    void loadTests()
    const load = async () => {
      const { data, error } = await client.from('strategies').select('*').order('updated_at', { ascending: false })
      if (!alive) return
      if (error) { setRunMessage(`Could not load saved strategies: Please try again.`); return }
      if (data?.length) {
        const mapped = data.map((row: any) => ({ ...starter, ...row.config, id: row.id, name: row.name, market: row.market || 'Synthetic demo market' })) as Strategy[]
        setStrategies(mapped)
        setStrategy(mapped[0])
      }
    }
    void load()
    return () => { alive = false }
  }, [session])

  const signalCount = tests.filter(test => test.result === 'signal').length
  const noSignalCount = tests.length - signalCount
  const evaluatedSignals = tests.reduce((sum, test) => sum + test.evaluatedSignals, 0)
  const resolvedSignals = tests.reduce((sum, test) => sum + test.resolvedSignals, 0)
  const favorableSignals = tests.reduce((sum, test) => sum + test.favorableSignals, 0)
  const followThrough = resolvedSignals ? Math.round(favorableSignals / resolvedSignals * 100) : null
  const activeSubscription = subscription?.plan_code === 'pro' && subscription?.status === 'active' &&
    (!subscription.current_period_end || Date.parse(subscription.current_period_end) > Date.now())
  const hasProAccess = isAdmin || activeSubscription
  const nav = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Digit Intelligence', icon: Activity },
    { label: 'Bot Builder', icon: Bot },
    { label: 'Strategy builder', icon: SlidersHorizontal },
    { label: 'Simulation lab', icon: FlaskConical },
    { label: 'Paper trading', icon: TrendingUp },
    { label: 'Trade history', icon: BarChart3 },
    { label: 'Instructions', icon: BookOpen },
    { label: 'Plans & billing', icon: CreditCard },
    ...(isAdmin ? [{ label: 'Admin console', icon: ShieldCheck }] : []),
  ]
  if (hasProAccess) nav.unshift({ label: 'Automation', icon: Bot }, { label: 'Live trading', icon: Zap })
  const currentPlanLabel = subscriptionLoading ? 'Checking…' : isAdmin ? 'Admin · Full access' : activeSubscription ? 'Pro' : 'Free'
  const updateStrategy = (patch: Partial<Strategy>) => setStrategy(current => ({ ...current, ...patch }))

  const saveStrategy = async () => {
    if (!strategy.name.trim()) { setRunMessage('Give this strategy a name before saving.'); return }
    const config = {
      direction: strategy.direction, stake: strategy.stake, duration: strategy.duration,
      tickWindow: strategy.tickWindow, threshold: strategy.threshold, ruleType: strategy.ruleType,
      maxStake: strategy.maxStake, maxTestsPerSession: strategy.maxTestsPerSession,
    }
    if (!supabase || !session?.user) {
      const local = { ...strategy, id: strategy.id === 'draft' ? `local-${crypto.randomUUID()}` : strategy.id }
      setStrategy(local)
      setStrategies(current => [local, ...current.filter(item => item.id !== local.id)])
      setRunMessage('Saved in this browser session. Sign in to sync across devices.')
      return
    }
    const payload = { user_id: session.user.id, name: strategy.name.trim(), broker: 'deriv', market: runMode === 'live' ? 'Deriv live market data' : 'Demo sample market', config, updated_at: new Date().toISOString() }
    try {
      const result = strategy.id !== 'draft' && !strategy.id.startsWith('local-')
        ? await supabase.from('strategies').update(payload).eq('id', strategy.id).select().single()
        : await supabase.from('strategies').insert(payload).select().single()
      if (result.error) { setRunMessage(`Could not save strategy: Please try again.`); return }
      const saved = { ...strategy, id: result.data.id }
      setStrategy(saved)
      setStrategies(current => [saved, ...current.filter(item => item.id !== saved.id)])
      setRunMessage('Strategy saved to your account.')
    } catch (error) {
      setRunMessage(error instanceof Error ? `Could not save strategy: Please try again.` : 'Could not save strategy. Check your connection and try again.')
    }
    return
  }

  const deleteStrategy = async (item: Strategy) => {
    if (!window.confirm(`Delete the strategy "${item.name}"?`)) return
    if (item.id.startsWith('local-') || item.id === 'draft') {
      setStrategies(current => current.filter(strategyItem => strategyItem.id !== item.id))
      if (strategy.id === item.id) setStrategy(starter)
      setRunMessage('Local strategy removed.')
      return
    }
    if (!supabase || !session?.user) return
    try {
      const { error } = await supabase.from('strategies').delete().eq('id', item.id).eq('user_id', session.user.id)
      if (error) { setRunMessage(`Could not delete strategy: Please try again.`); return }
      setStrategies(current => current.filter(strategyItem => strategyItem.id !== item.id))
      if (strategy.id === item.id) setStrategy(starter)
      setRunMessage('Strategy deleted from your account.')
    } catch (error) {
      setRunMessage(error instanceof Error ? `Could not delete strategy: Please try again.` : 'Could not delete strategy. Check your connection and try again.')
    }
  }

  const runSimulation = async () => {
    if (running) return
    if (sessionStopped) { setRunMessage('This test session is stopped. Reset it to continue.'); return }
    if (sessionTestCount >= strategy.maxTestsPerSession) { setSessionStopped(true); setRunMessage('Session test limit reached. Reset the session to continue.'); return }
    if (!Number.isFinite(strategy.stake) || strategy.stake <= 0 || strategy.stake > strategy.maxStake) {
      setRunMessage(`Reference stake must be between $0.10 and your ${strategy.maxStake.toFixed(2)} demo cap.`)
      return
    }
    if (runMode === 'live' && !quoteFresh) {
      setRunMessage('The live Deriv feed is disconnected or stale, so buffered prices were not used. Wait for fresh ticks or switch to demo mode.')
      return
    }
    setRunning(true)
    const testSequence = runMode === 'live' ? marketTicks.join(',') : tickSequence
    const prices = testSequence.split(/[，,\s]+/).filter(Boolean).map(Number)
    // Matches the database constraint on strategy_rule_tests.tick_values, so a saved test never fails after calculation.
    if (prices.length > MAX_TEST_OBSERVATIONS) {
      setRunMessage(`A test sequence can contain at most ${MAX_TEST_OBSERVATIONS.toLocaleString()} observations. Remove some values and try again.`)
      setRunning(false)
      return
    }
    const evaluation = evaluateCandleStrategy(prices, strategy.ruleType, strategy.direction, strategy.duration)
    if ('error' in evaluation) {
      setRunMessage(evaluation.error)
      setRunning(false)
      return
    }
    setLastRunReport({summary:evaluation.summary,signal:evaluation.signal,percent:evaluation.percent,resolved:evaluation.resolvedSignals,favorable:evaluation.favorableSignals,signals:evaluation.evaluatedSignals,candles:evaluation.candles.length,observations:prices.length,quality:evaluation.sampleQuality,indicator:evaluation.indicatorValue,changePercent:evaluation.changePercent,horizon:strategy.duration})
    const record: TestRecord = {
      id: crypto.randomUUID(), strategyName: strategy.name, ruleType: strategy.ruleType, marketSymbol: runMode === 'live' ? selectedMarket.symbol : 'SAMPLE', sourceMode: runMode, direction: strategy.direction, threshold: strategy.threshold,
      result: evaluation.signal ? 'signal' : 'no-signal',
      directionalPercent: evaluation.percent, movesChecked: evaluation.candlesChecked,
      time: new Date().toLocaleString(),
      createdAt: new Date().toISOString(),
      tickValues: prices,
      evaluatedSignals: evaluation.evaluatedSignals,
      resolvedSignals: evaluation.resolvedSignals,
      favorableSignals: evaluation.favorableSignals,
    }
    if (supabase && session?.user) {
      try {
        const { error } = await supabase.from('strategy_rule_tests').insert({
          user_id: session.user.id,
          strategy_name: strategy.name,
          rule_type: strategy.ruleType,
          market_symbol: runMode === 'live' ? selectedMarket.symbol : 'SAMPLE',
          source_mode: runMode,
          strategy_id: strategy.id !== 'draft' && !strategy.id.startsWith('local-') ? strategy.id : null,
          tick_values: record.tickValues,
          direction: record.direction,
          threshold: strategy.threshold,
          matching_percent: record.directionalPercent,
          moves_checked: record.movesChecked,
          result: record.result,
          evaluated_signals: record.evaluatedSignals,
          resolved_signals: record.resolvedSignals,
          favorable_signals: record.favorableSignals,
        })
        if (error) { setRunMessage(`Test calculated, but could not save it: Please try again.`); setRunning(false); return }
      } catch (error) {
        setRunMessage(error instanceof Error ? `Could not save test history: Please try again.` : 'Could not save test history. Try again.')
        setRunning(false)
        return
      }
    }
    setTests(current => [record, ...current])
    setSessionTestCount(count => count + 1)
    setRunMessage(`${evaluation.signal ? 'Rule active' : 'No current rule signal'}: ${evaluation.summary}. Historical follow-through: ${evaluation.favorableSignals}/${evaluation.resolvedSignals} resolved signals (${evaluation.percent}%) moved in the selected direction after ${strategy.duration} candles. No orders were placed.`)
    setRunning(false)
  }

  const exportHistory = () => {
    if (!tests.length) return
    const headers = ['created_at','strategy_name','rule_type','market_symbol','source_mode','direction','indicator_rule','follow_through_percent','result','candles_checked','evaluated_signals','resolved_signals','favorable_signals','price_observations']
    const rows = tests.map(test => [
      test.createdAt, test.strategyName, test.ruleType, test.marketSymbol, test.sourceMode, test.direction, test.threshold, test.directionalPercent, test.result,
      test.movesChecked, test.evaluatedSignals, test.resolvedSignals, test.favorableSignals,
      JSON.stringify(test.tickValues),
    ].map(value => `"${String(value).replace(/"/g, '""')}"`).join(','))
    const csv = [headers.join(','), ...rows].join('\n')
    // '﻿' is a real UTF-8 byte-order mark (an escaped backslash would export the literal text "﻿").
    const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8;' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'ricom-test-history.csv'
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const loadMoreHistory = async () => {
    if (!supabase || !session?.user || historyLoadingMore || !historyHasMore) return
    setHistoryLoadingMore(true)
    const cursor = historyCursor
    if (!cursor) { setHistoryHasMore(false); setHistoryLoadingMore(false); return }
    const { data, error } = await supabase.from('strategy_rule_tests').select('*')
      .or(`created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100)
    if (error) {
      setRunMessage(`Could not load older test history: Please try again.`)
    } else {
      const older = (data || []).map((row: any) => ({
        id: row.id, strategyName: row.strategy_name || 'Legacy test', ruleType: (row.rule_type || 'ema-cross') as CandleRule, marketSymbol: row.market_symbol || '—', sourceMode: row.source_mode === 'live' ? 'live' : 'demo', direction: row.direction, threshold: row.threshold, result: row.result,
        directionalPercent: row.matching_percent, movesChecked: row.moves_checked,
        time: new Date(row.created_at).toLocaleString(), createdAt: row.created_at, tickValues: row.tick_values,
        evaluatedSignals: row.evaluated_signals || 0, resolvedSignals: row.resolved_signals || 0,
        favorableSignals: row.favorable_signals || 0,
      })) as TestRecord[]
      setTests(current => [...current, ...older])
      if (data?.length) setHistoryCursor({ createdAt: data[data.length - 1].created_at, id: data[data.length - 1].id })
      setHistoryHasMore(older.length === 100)
    }
    setHistoryLoadingMore(false)
  }

  const authenticate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) { setAuthMessage('Sign-in is temporarily unavailable. Please try again later.'); return }
    setAuthBusy(true)
    setAuthMessage('')
    try {
      if (authMode === 'reset' && !awaitingEmailOtp) {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
        setAuthMessage(error?.status === 429
          ? 'Too many requests. Wait a few minutes and try again.'
          : 'If an account exists for that email, a password reset link has been sent.')
        return
      }
      if (authMode === 'recovery' && !awaitingEmailOtp) {
        if (password.length < 8) { setAuthMessage('Use at least 8 characters.'); return }
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        setPassword('')
        setAuthMode('signin')
        setAuthOpen(false)
        setAuthMessage('Password updated. You are signed in.')
        return
      }
      if (awaitingEmailOtp) {
        const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: emailOtp.trim(), type: 'signup' })
        if (error) throw error
        setAwaitingEmailOtp(false)
        setEmailOtp('')
        setPassword('')
        setAuthMessage('Email confirmed. Your Ricom account is ready.')
        setAuthOpen(false)
        return
      }
      const result = authMode === 'signup'
        ? await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { emailRedirectTo: window.location.origin },
          })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (result.error) throw result.error
      if (authMode === 'signin') {
        setAuthOpen(false)
        setPassword('')
        setAuthMessage('Signed in successfully.')
        return
      }
      setAwaitingEmailOtp(true)
      setPassword('')
      setAuthMessage('We sent a six-digit confirmation code to your email. Enter it here to activate your account.')
    } catch (error) {
      const authError = error && typeof error === 'object' ? error as { message?: string; code?: string; status?: number } : {}
      const message = (authError.message || '').toLowerCase()
      if (message.includes('failed to fetch') || message.includes('networkerror') || message.includes('load failed')) {
        setAuthMessage('Ricom could not reach its sign-in service. Check your connection and try again. Your account and saved data are safe.')
      } else if (authError.code === 'invalid_credentials' || message.includes('invalid login credentials')) {
        setAuthMessage('Email or password is incorrect. Check both and try again.')
      } else if (authError.status === 429) {
        setAuthMessage('Too many sign-in attempts. Wait a few minutes and try again.')
      } else {
        setAuthMessage('Authentication could not be completed. Please try again.')
      }
    } finally {
      setAuthBusy(false)
    }
  }
  const resendCode = async () => {
    if (!supabase || !email.trim() || authBusy) { setAuthMessage('Enter your email address first.'); return }
    setAuthBusy(true)
    setAuthMessage('')
    try {
      const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() })
      if (error) throw error
      setAuthMessage('A new confirmation code has been sent. Check your inbox and spam folder.')
    } catch (error) {
      setAuthMessage('Could not resend the code. Please wait and try again.')
    } finally {
      setAuthBusy(false)
    }
  }

  const authView = awaitingEmailOtp ? 'otp' : authMode
  const authTitle = { otp: 'Confirm your email', signup: 'Create your workspace', signin: 'Welcome back', reset: 'Reset your password', recovery: 'Choose a new password' }[authView]
  const authSubtitle = { otp: 'Enter the six-digit code we sent to your email address.', signup: 'Sign in to sync your saved strategy configurations.', signin: 'Sign in to sync your saved strategy configurations.', reset: 'Enter your email and we will send a link to set a new password.', recovery: 'Enter a new password for your Ricom account.' }[authView]
  const authSubmitLabel = { otp: 'Verify email', signup: 'Create account', signin: 'Sign in', reset: 'Send reset link', recovery: 'Update password' }[authView]
  const signOut = async () => {
    try {
      const { error } = await supabase?.auth.signOut() || {}
      if (error) { setRunMessage(`Could not sign out: Please try again.`); return }
      setSession(null)
      setAuthOpen(false)
      setRunMessage('Signed out. Account data is no longer shown.')
    } catch (error) {
      setRunMessage(error instanceof Error ? `Could not sign out: Please try again.` : 'Could not sign out. Check your connection and try again.')
    }
  }

  const handleAssistantSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const message = assistantInput.trim()
    if (!message || assistantBusy) return
    if (!supabase || !session?.user) {
      setAssistantMessages(current => [...current, { role: 'assistant', content: 'Please sign in to use Spriggo AI.' }])
      setAssistantOpen(true)
      return
    }
    const assistantUsesLiveFeed = runMode === 'live' || activeTab === 'Digit Intelligence' || activeTab === 'Bot Builder' || activeTab === 'Automation'
    const prices = (assistantUsesLiveFeed ? marketTicks : tickSequence.split(/[，,\\s]+/).filter(Boolean).map(Number))
      .filter(value => Number.isFinite(value) && value > 0).slice(-120)
    const context = {
      mode: assistantUsesLiveFeed ? 'live' : 'demo',
      market: assistantUsesLiveFeed ? selectedMarket.name + ' (' + selectedMarket.symbol + ')' : 'Synthetic demo sequence',
      marketSymbol: assistantUsesLiveFeed ? selectedMarket.symbol : 'SAMPLE',
      currentWorkspace: activeTab,
      currentRunSummary: lastRunReport
        ? `${lastRunReport.summary} | signal=${lastRunReport.signal} | rule observations=${lastRunReport.observations} | candles=${lastRunReport.candles} | triggers=${lastRunReport.signals} | resolved=${lastRunReport.resolved} | favorable=${lastRunReport.favorable} | follow-through=${lastRunReport.percent}% | sample quality=${lastRunReport.quality} | indicator=${lastRunReport.indicator}`
        : 'No completed local strategy run is currently available.',
      recentTests: tests.slice(0, 8).map(test => ({
        ruleType: test.ruleType, result: test.result, followThrough: test.directionalPercent,
        resolved: test.resolvedSignals, market: test.marketSymbol, mode: test.sourceMode,
      })),
      marketDataStatus: assistantUsesLiveFeed
        ? (quoteFresh
          ? 'Deriv public market feed selected; fresh live ticks are arriving, but this request does not include an independently verified quote timestamp.'
          : 'Deriv public market feed selected, but it is currently disconnected or stale; the observations below may be out of date.')
        : 'Synthetic/demo sequence; not a broker price feed.',
      latestPrice: prices.length ? prices[prices.length - 1] : null,
      recentObservations: prices,
      quoteDecimals: selectedMarket.decimals,
      recentCandles: buildCandles(prices, 3).filter(candle => candle !== null).slice(-20),
      strategy: {
        name: strategy.name,
        ruleType: strategy.ruleType,
        direction: strategy.direction,
        duration: strategy.duration,
        stake: strategy.stake,
        threshold: strategy.threshold,
      },
    }
    const history = assistantMessages.slice(-8).map(item => ({ role: item.role, content: item.content }))
    setAssistantInput('')
    setAssistantMessages(current => [...current, { role: 'user', content: message }])
    setAssistantBusy(true)
    try {
      const { data, error } = await supabase.functions.invoke('spriggo-chat', {
        body: { message, history, context },
      })
      if (error || data?.error) {
        setAssistantMessages(current => [...current, { role: 'assistant', content: 'Spriggo AI is temporarily unavailable. Please try again.' }])
      } else if (typeof data?.answer === 'string' && data.answer.trim()) {
        setAssistantMessages(current => [...current, { role: 'assistant', content: data.answer.trim() }])
      } else {
        setAssistantMessages(current => [...current, { role: 'assistant', content: 'Spriggo returned an incomplete answer. Please try again.' }])
      }
    } catch {
      setAssistantMessages(current => [...current, { role: 'assistant', content: 'Connection interrupted. Check your connection and try again.' }])
    } finally {
      setAssistantBusy(false)
    }
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Activity size={20}/></div><span>ricom<span className="brand-dot">.</span></span><button className="icon-btn mobile-close" onClick={() => setMobileNav(false)}><X size={18}/></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <button type="button" className="workspace-switch" aria-label="Open workspace settings" title="Open workspace settings" onClick={() => { setActiveTab("Settings"); setMobileNav(false) }}><span className="workspace-avatar">R</span><span><strong>Ricom Lab</strong><small>Personal workspace · Settings</small></span><ChevronDown size={15}/></button>
        <div className="nav-label">PLATFORM</div>
        <nav>{nav.map(item => <button key={item.label} className={`nav-item ${activeTab === item.label ? 'active' : ''}`} onClick={() => { setActiveTab(item.label); setMobileNav(false) }}><item.icon size={17}/><span>{item.label}</span></button>)}</nav>
        <div className="sidebar-bottom">
          <div className="security-card"><div className="security-icon"><ShieldCheck size={17}/></div><div><strong>{hasProAccess ? 'Deriv trading' : 'Simulation mode'}</strong><small>{hasProAccess ? 'Your connected account' : 'No broker execution'}</small></div><span className="status-dot"/></div>
          <button className={`nav-item ${activeTab === 'Settings' ? 'active' : ''}`} onClick={() => { setActiveTab('Settings'); setMobileNav(false) }}><Settings2 size={17}/>Settings</button>
          <div className="profile-row"><div className="profile-avatar">{session?.user?.email?.[0]?.toUpperCase() || 'G'}</div><div className="profile-info"><strong>{session?.user?.email?.split('@')[0] || 'Guest user'}</strong><small>{isAdmin ? 'Administrator · Full access' : session ? 'Account connected' : 'Local preview'}</small></div>{session ? <button className="icon-btn" title="Sign out" onClick={signOut}><LogOut size={16}/></button> : <button className="icon-btn" title="Sign in" onClick={() => { setAuthMode('signin'); setAuthOpen(true) }}><ChevronRight size={17}/></button>}</div>
          <button className="nav-item deriv-menu-connect" onClick={() => { setActiveTab('Settings'); setMobileNav(false); if (!session) { setAuthMode('signin'); setAuthOpen(true) } }}><Link2 size={17}/><span>{session ? 'Connect Deriv' : 'Sign in to connect Deriv'}</span></button>
        </div>
      </aside>
      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}
      <button type="button" className="mobile-menu-floating" aria-label="Open Ricom navigation" title="Open navigation" onClick={() => setMobileNav(true)}><Menu size={19}/></button>
      <main className="main-area">
        <header className="topbar"><div className="topbar-left">{activeTab !== 'Overview' && <button type="button" className="icon-btn page-back" aria-label="Back to overview" title="Back to overview" onClick={() => { setActiveTab('Overview'); setMobileNav(false) }}><ArrowLeft size={18}/></button>}<button type="button" className="icon-btn mobile-menu" aria-label="Open navigation menu" title="Open navigation menu" onClick={() => setMobileNav(true)}><Menu size={19}/></button><span className="breadcrumb">Workspace</span><ChevronRight size={14}/><strong>{activeTab}</strong></div><div className="topbar-right"><div className="live-indicator"><span/>WORKSPACE READY</div><button className="icon-btn" title="Help" onClick={() => setRunMessage('Ricom tests your rule against the tick values you provide. It does not forecast markets.')}><CircleHelp size={17}/></button><button className="top-avatar" onClick={() => { if (session) setActiveTab('Settings'); else { setAuthMode('signin'); setAuthOpen(true) } }}>{session?.user?.email?.[0]?.toUpperCase() || 'G'}</button></div></header>
        <div className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>RICOM · MARKET RESEARCH WORKSPACE</div><h1>{activeTab === 'Overview' ? 'Your strategy command centre' : activeTab}</h1><p>{activeTab === 'Live trading' ? 'Place Rise/Fall trades on your own Deriv account.' : activeTab === 'Plans & billing' ? 'Manage your Ricom plan and payment preferences.' : activeTab === 'Simulation lab' ? 'Explore price structure, candle patterns and indicator-based rules.' : activeTab === 'Digit Intelligence' ? 'Inspect recent last-digit frequencies for Matches/Differs and Over/Under contracts.' : activeTab === 'Bot Builder' ? 'Assemble no-code Deriv strategies with explicit entry rules and risk controls.' : activeTab === 'Automation' ? 'HL Pro tick-confirmation automation on your connected Deriv demo account.' : activeTab === 'Paper trading' ? 'Practice orders with a persistent $10,000 virtual wallet and live Deriv prices.' : activeTab === 'Instructions' ? 'How to connect Deriv, run contracts safely and understand trading risk.' : 'Build your rules. Configure your trading approach. Review market behaviour.'}</p></div>{(activeTab === 'Overview' || activeTab === 'Strategy builder') && <div className="heading-actions"><span className="demo-pill"><span/> {isAdmin ? 'RESEARCH TOOLS' : 'TEST ENVIRONMENT'}</span><button className="button button-primary" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={16}/> New strategy</button></div>}</div>
          <div className="notice"><div className="notice-icon"><ShieldCheck size={17}/></div><div><strong>{activeTab === 'Live trading' ? 'The LIVE account uses real money' : activeTab === 'Plans & billing' ? 'Payments are not live yet' : activeTab === 'Digit Intelligence' ? 'Historical digit statistics · not a forecast' : activeTab === 'Bot Builder' ? 'Strategy design · demo-first' : activeTab === 'Automation' ? 'HL Pro automation · demo-only' : activeTab === 'Paper trading' ? 'Paper trading · $10,000 virtual balance' : runMode === 'live' ? 'Live market data · rule testing' : 'Demo simulation mode'}</strong><span>{activeTab === 'Live trading' ? 'Demo is selected first. Every trade needs your confirmation.' : activeTab === 'Plans & billing' ? 'Ricom subscriptions are being prepared. Checkout stays disabled until merchant verification and payment processing are approved.' : activeTab === 'Digit Intelligence' ? 'Counts and percentages describe the selected historical tick sample only. A frequent or rare digit does not make it more likely to appear next.' : activeTab === 'Bot Builder' ? 'Create and validate a bot configuration here. Automated Deriv contract execution is available in the separate Automation workspace.' : activeTab === 'Automation' ? "Automation is demo-only. Each confirmed directional streak can trigger one directional demo contract; Ricom avoids the XML's opposing two-contract purchase pair and enforces one open automated contract at a time." : activeTab === 'Paper trading' ? 'Orders are simulated locally using live Deriv public prices. No broker order or real funds are used.' : runMode === 'live' ? 'Ricom reads public Deriv market prices for analysis. ' + (hasProAccess ? 'Place trades in the Live trading tab.' : 'Broker execution requires an active Pro plan.') : 'Ricom tests your sample data locally. Switch to Live Market Data to analyse recent Deriv prices.'}</span></div></div>
          {activeTab === 'Overview' && <section className="home-hero"><div className="home-hero-copy"><span className="hero-overline">THE MARKET IS A DATASET. YOUR RULES ARE THE HYPOTHESIS.</span><h2>Build a thesis.<br/><em>Test the evidence.</em></h2><p>Stream live Deriv prices, test 12 technical rule sets against historical observations, and practise execution with a $10,000 paper account.</p><div className="hero-actions"><button className="button button-primary" onClick={() => setActiveTab('Simulation lab')}><FlaskConical size={16}/> Open simulation lab</button><button className="button button-secondary" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={16}/> Build a strategy</button><button className="button button-secondary" onClick={() => setActiveTab('Paper trading')}><TrendingUp size={16}/> Paper trade</button></div></div><div className="hero-orbit"><div className="hero-orbit-ring ring-one"/><div className="hero-orbit-ring ring-two"/><div className="hero-orbit-core"><Activity size={30}/><strong>RICOM</strong><small>RESEARCH ENGINE</small></div><span className="orbit-tag tag-one">EMA</span><span className="orbit-tag tag-two">RSI</span><span className="orbit-tag tag-three">OHLC</span></div><div className="hero-bottom"><span><i/> LIVE MARKET DATA + REPLAY</span><span>12 TECHNICAL RULES</span><span>$10K PAPER WALLET</span></div></section>}
          {activeTab === 'Instructions' ? (
            <section className="billing-page instructions-page">
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">RICOM USER GUIDE</div><h2>Getting started</h2></div><BookOpen size={19}/></div>
                <ol className="instructions-list">
                  <li><strong>Create and secure your Ricom account.</strong><span>Use a unique password, verify your email and never share your Ricom or Deriv credentials.</span></li>
                  <li><strong>Connect your own Deriv account.</strong><span>Open Settings, choose Connect Deriv and approve the requested access on Deriv. Ricom uses the account you authorize; it does not pool or custody customer funds.</span></li>
                  <li><strong>Choose the correct account mode.</strong><span>Start with a Deriv demo account. Confirm the account ID and currency before requesting a quote or buying a contract. Demo funds are virtual; real-account funds are not.</span></li>
                  <li><strong>Configure the market and contract.</strong><span>Select the market, Rise or Fall direction, stake and duration. Review the live quote and payout before confirming. A quote is not an order.</span></li>
                  <li><strong>Confirm and monitor every contract.</strong><span>Only a successful Deriv buy confirmation means an order was placed. Check its status until Deriv reports settlement. Do not retry an uncertain order until its status is reconciled.</span></li>
                </ol>
              </section>
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">RUNS & PERFORMANCE</div><h2>Understanding your results</h2></div><BarChart3 size={19}/></div>
                <p>Ricom distinguishes market signals, quotes, placed contracts and settled contracts. A signal is not a trade, a quote is not a trade, and a pending contract is not a win or loss.</p>
                <ul className="instructions-list compact-list">
                  <li><strong>Contracts run:</strong><span>Count only orders Deriv confirms as successfully purchased.</span></li>
                  <li><strong>Contracts won:</strong><span>Settled contracts with a positive net profit reported by Deriv.</span></li>
                  <li><strong>Contracts lost:</strong><span>Settled contracts with a negative or zero net profit. Pending and unknown outcomes remain separate.</span></li>
                  <li><strong>Net P/L:</strong><span>Use the settled profit values returned by Deriv, not estimated candle follow-through or a strategy signal percentage.</span></li>
                </ul>
                <p className="billing-footnote">Strategy rule evaluation and historical backtesting are research features. They do not place contracts. Manual Deriv execution is available in Live trading when your account and access checks permit it. Automated strategy execution must not be represented as active unless the bot has actually placed and reconciled the orders.</p>
              </section>
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">IMPORTANT RISK NOTICE</div><h2>Precautions and responsibility</h2></div><ShieldCheck size={19}/></div>
                <ul className="instructions-list compact-list">
                  <li><strong>You can lose your full stake.</strong><span>Rise/Fall and other derivative contracts are high risk. Never trade money you cannot afford to lose.</span></li>
                  <li><strong>No guaranteed results.</strong><span>Signals, indicators, historical tests and AI-generated analysis can be wrong. Past performance does not predict future results.</span></li>
                  <li><strong>Check before confirming.</strong><span>Verify the account mode, market, direction, stake, duration, quote, payout and currency. Keep stakes small while learning.</span></li>
                  <li><strong>Use limits and stop when needed.</strong><span>Set a personal loss limit, avoid chasing losses, do not borrow to trade, and stop if prices, connection or contract status are unclear.</span></li>
                  <li><strong>Protect account access.</strong><span>Authorize only the official Ricom connection flow. Never send passwords, API tokens, one-time codes or recovery links to anyone.</span></li>
                </ul>
                <p className="billing-footnote">Ricom provides software tools and information, not investment advice, a guarantee of profit or a promise that any strategy will succeed. You are responsible for reviewing and confirming your own manual trades and for the decisions made on your Deriv account. To the extent permitted by applicable law, Ricom and its operators are not responsible for losses arising from user-directed manual trading, market movements, incorrect settings, connectivity issues or third-party broker actions. This notice does not exclude liability that cannot legally be excluded, and does not replace the broker's terms or your local legal obligations.</p>
              </section>
            </section>
          ) : activeTab === 'Live trading' && hasProAccess ? (
            <section className="billing-page"><DerivTradingDesk onConnect={() => setActiveTab('Settings')} /></section>
          ) : activeTab === 'Admin console' ? (
            <AdminConsole
              onUseSuggestion={(value) => {
                setStrategy(current => ({ ...current, name: value.name, ruleType: value.ruleType, direction: value.direction, duration: value.duration }))
                setActiveTab('Strategy builder')
              }}
              onAskSpriggo={(prompt) => {
                setAssistantInput(prompt)
                setAssistantOpen(true)
              }}
            />
          ) : activeTab === 'Plans & billing' ? (
            <section className="billing-page">
              <div className="billing-summary panel">
                <div><div className="panel-kicker">YOUR ACCOUNT</div><h2>Current plan: {currentPlanLabel}</h2><p>{session ? (isAdmin ? 'Complimentary administrator access is active on this account.' : activeSubscription ? 'Your Pro subscription is active.' : 'You are currently using Ricom for free.') : 'Sign in to view your account subscription status.'}</p></div>
                <span className={hasProAccess ? 'billing-status active' : 'billing-status'}>{subscriptionLoading ? 'CHECKING' : isAdmin ? 'ADMIN ACCESS' : activeSubscription ? 'ACTIVE' : 'FREE'}</span>
              </div>
              <div className="billing-plans">
                <article className="plan-card panel">
                  <div className="plan-topline"><span className="panel-kicker">START HERE</span><span className="plan-tag">CURRENT BASE</span></div>
                  <h2>Free</h2><div className="plan-price">$0 <small>USD / forever</small></div>
                  <p className="plan-description">Explore Ricom's strategy workspace and simulation tools.</p>
                  <ul><li>Strategy builder</li><li>Offline rule testing</li><li>Saved test history</li></ul>
                  <button className="button button-secondary plan-button" disabled>{activeSubscription ? 'Included with your account' : 'Your current plan'}</button>
                </article>
                <article className="plan-card plan-featured panel">
                  <div className="plan-topline"><span className="panel-kicker">FOR POWER USERS</span><span className="plan-tag pro-tag">PRO · PLANNED</span></div>
                  <h2>Pro</h2><div className="plan-price">$3.99 <small>USD / month</small></div>
                  <div className="annual-price">Or $39.99 USD per year · save about 16%</div>
                  <p className="plan-description">For users who need deeper analysis and more room to work.</p>
                  <ul><li>Higher analysis limits</li><li>Expanded reports and exports</li><li>More saved strategy capacity</li><li>Priority feature access</li></ul>
                  <button className="button button-primary plan-button" disabled><CreditCard size={15}/> Checkout not available yet</button>
                </article>
              </div>
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">PAYMENT METHODS</div><h2>Global payment options</h2></div><ShieldCheck size={19}/></div>
                <div className="payment-methods">
                  <div className="payment-method"><Smartphone size={20}/><div><strong>M-Pesa via Flutterwave</strong><small>Kenya · KES checkout · manual renewal initially</small></div><span className="payment-status">PLANNED</span></div>
                  <div className="payment-method"><CreditCard size={20}/><div><strong>Visa / Mastercard via Flutterwave</strong><small>Card checkout · recurring card plans supported</small></div><span className="payment-status">PLANNED</span></div>
                  <div className="payment-method"><CreditCard size={20}/><div><strong>PayPal</strong><small>International option · separate merchant setup required</small></div><span className="payment-status">LATER</span></div>
                </div>
                <p className="billing-footnote">Prices are listed in USD. Flutterwave supports Kenyan card and M-Pesa collections in KES; the final local amount and any conversion must be shown before confirmation. Flutterwave recurring payment plans are card-only, so M-Pesa subscriptions will initially renew manually. Checkout remains disabled until merchant approval, server-side verification, refunds and subscription activation are tested.</p>
              </section>
            </section>
          ) : activeTab === 'Settings' ? (
            <section className="billing-page settings-page">
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">ACCOUNT PREFERENCES</div><h2>Workspace settings</h2></div><Settings2 size={19}/></div>
                <div className="settings-row"><span>Signed-in account</span><strong>{session?.user?.email || 'Guest session'}</strong></div>
                <div className="settings-row"><span>Account status</span><strong>{session ? 'Signed in' : 'Local guest mode'}</strong></div>
                <div className="field-group"><label>DEFAULT SIMULATION MODE</label><div className="mode-switch"><button className={runMode === 'demo' ? 'active' : ''} onClick={() => setRunMode('demo')}>Demo mode</button><button className={runMode === 'live' ? 'active' : ''} onClick={() => setRunMode('live')}>Live market data</button></div><small className="field-hint">{isAdmin ? 'Live market data is read-only. Place trades in the Live trading tab.' : 'Live market data is read-only. Real-money order execution is not available.'}</small></div>
              </section>
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">MARKET CONNECTION</div><h2>Deriv public data feed</h2></div><Radio size={19}/></div>
                <p className="billing-footnote">Ricom can load active Deriv symbols, historical ticks, live price updates and available contract types. Markets are selected individually; availability depends on the symbols Deriv currently publishes.</p>
                <p className="billing-footnote">This connection is read-only. It does not sign in to Deriv, request a trade proposal, place an order or handle customer funds.</p>
              </section>
              <DerivAccountConnection userId={session?.user?.id || null} />
              <section className="panel payment-panel">
                <div className="panel-heading"><div><div className="panel-kicker">SECURITY</div><h2>Account protection</h2></div><ShieldCheck size={19}/></div>
                <p className="billing-footnote">Use a unique password and keep your sign-in details private. Email verification depends on Ricom's email delivery settings.</p>
              </section>
            </section>
          ) : (
          <>
          {activeTab === 'Overview' && <section className="stats-grid">
            <div className="stat-card"><div className="stat-top"><span>TESTS THIS SESSION</span><FlaskConical size={17}/></div><div className="stat-value">{sessionTestCount.toString().padStart(2,'0')}</div><div className="stat-foot"><span className="neutral-tag">{session ? 'ACCOUNT-SAVED' : 'LOCAL SESSION'}</span><span>Limit: {strategy.maxTestsPerSession}</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>RULE MATCHES</span><Crosshair size={17}/></div><div className="stat-value positive">{signalCount}</div><div className="stat-foot"><span className="positive-text">Matched conditions</span><span>Not winning trades</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>NO SIGNAL</span><Activity size={17}/></div><div className="stat-value">{noSignalCount}</div><div className="stat-foot"><span>Below threshold</span><span>Rule test results</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>SAMPLE FOLLOW-THROUGH</span><TrendingUp size={17}/></div><div className="stat-value">{followThrough === null ? '—' : followThrough}<small>{followThrough === null ? '' : '%'}</small></div><div className="stat-foot"><span>{evaluatedSignals} signals tested · {favorableSignals}/{resolvedSignals} moved as selected</span><span>Supplied data only</span></div></div>
          </section>}
          {(activeTab === 'Overview' || activeTab === 'Strategy builder' || activeTab === 'Simulation lab' || activeTab === 'Paper trading' || activeTab === 'Digit Intelligence' || activeTab === 'Bot Builder' || activeTab === 'Automation') && <div className={`dashboard-grid ${activeTab === 'Strategy builder' ? 'builder-only' : ''} ${activeTab === 'Simulation lab' ? 'lab-grid' : ''} ${activeTab === 'Paper trading' ? 'paper-grid' : ''} ${activeTab === 'Digit Intelligence' ? 'digit-grid' : ''} ${activeTab === 'Bot Builder' ? 'bot-builder-grid' : ''}`}>
            <MarketTimeline onTicksChange={setMarketTicks} onTick={handleMarketTick} onMarketChange={setSelectedMarket} onFreshnessChange={setQuoteFresh} />
            {activeTab === 'Digit Intelligence' && <LastDigitAnalyzer ticks={marketTicks} decimals={selectedMarket.decimals} marketName={selectedMarket.name} marketSymbol={selectedMarket.symbol} feedFresh={quoteFresh} />}
            {activeTab === 'Bot Builder' && <BotBuilder ticks={marketTicks} decimals={selectedMarket.decimals} marketName={selectedMarket.name} marketSymbol={selectedMarket.symbol} feedFresh={quoteFresh} />}
            {activeTab === 'Automation' && hasProAccess && <HLProBotDesk ticks={marketTicks} tickRevision={marketTickRevision} marketName={selectedMarket.name} marketSymbol={selectedMarket.symbol} feedFresh={quoteFresh} hasProAccess={hasProAccess} isAdmin={isAdmin} />}
            {activeTab === 'Paper trading' && <><SafeDisconnectPanel userId={session?.user?.id || null} marketSymbol={selectedMarket.symbol} onBlockedChange={setSafeDisconnectBlocked} /><PaperTradingDesk price={quoteFresh && marketTicks.length ? marketTicks[marketTicks.length - 1] : null} symbol={selectedMarket.symbol} marketName={selectedMarket.name} entriesBlocked={safeDisconnectBlocked} /></>}
            {activeTab === 'Simulation lab' && <CandleChart prices={runMode === 'live' ? marketTicks : tickSequence.split(/[，,\s]+/).filter(Boolean).map(Number)} />}
            {activeTab === 'Simulation lab' && <HistoricalBacktest symbol={selectedMarket.symbol} marketName={selectedMarket.name} rule={strategy.ruleType} direction={strategy.direction} expiryCandles={strategy.duration} />}
            {(activeTab === 'Overview' || activeTab === 'Strategy builder') && <section className="panel builder-panel"><div className="panel-heading"><div><div className="panel-kicker">RULE CONFIGURATION</div><h2>Strategy builder</h2></div><div className="builder-icon"><SlidersHorizontal size={17}/></div></div>
              <div className="field-group"><label>STARTER RULE PRESETS <span className="field-hint inline-hint">Configuration examples only</span></label><div className="preset-buttons strategy-library"><button type="button" key="ema-cross" onClick={() => updateStrategy({name:'EMA trend study',ruleType:'ema-cross' as CandleRule,direction:'rise',duration:3})}>EMA trend</button><button type="button" key="sma-cross" onClick={() => updateStrategy({name:'SMA cross study',ruleType:'sma-cross' as CandleRule,direction:'rise',duration:3})}>SMA cross</button><button type="button" key="rsi-reversal" onClick={() => updateStrategy({name:'RSI reversal study',ruleType:'rsi-reversal' as CandleRule,direction:'rise',duration:3})}>RSI reversal</button><button type="button" key="macd-cross" onClick={() => updateStrategy({name:'MACD study',ruleType:'macd-cross' as CandleRule,direction:'rise',duration:3})}>MACD</button><button type="button" key="bollinger-reversal" onClick={() => updateStrategy({name:'Bollinger study',ruleType:'bollinger-reversal' as CandleRule,direction:'rise',duration:3})}>Bollinger</button><button type="button" key="stochastic-reversal" onClick={() => updateStrategy({name:'Stochastic study',ruleType:'stochastic-reversal' as CandleRule,direction:'rise',duration:3})}>Stochastic</button><button type="button" key="breakout" onClick={() => updateStrategy({name:'Breakout study',ruleType:'breakout' as CandleRule,direction:'rise',duration:3})}>Breakout</button><button type="button" key="atr-breakout" onClick={() => updateStrategy({name:'ATR breakout study',ruleType:'atr-breakout' as CandleRule,direction:'rise',duration:3})}>ATR breakout</button><button type="button" key="inside-bar" onClick={() => updateStrategy({name:'Inside bar study',ruleType:'inside-bar' as CandleRule,direction:'rise',duration:3})}>Inside bar</button><button type="button" key="engulfing" onClick={() => updateStrategy({name:'Engulfing study',ruleType:'engulfing' as CandleRule,direction:'rise',duration:3})}>Engulfing</button><button type="button" key="candle-streak" onClick={() => updateStrategy({name:'Candle streak study',ruleType:'candle-streak' as CandleRule,direction:'rise',duration:3})}>Candle streak</button><button type="button" key="donchian-midline" onClick={() => updateStrategy({name:'Donchian study',ruleType:'donchian-midline' as CandleRule,direction:'rise',duration:3})}>Donchian</button></div></div>
              <div className="field-group"><label>STRATEGY NAME</label><input value={strategy.name} onChange={e => updateStrategy({name:e.target.value})} maxLength={80}/></div>
              <div className="field-group"><label>INDICATOR ENGINE</label><select className="rule-select" value={strategy.ruleType} onChange={e => updateStrategy({ruleType:e.target.value as CandleRule})}><option value="ema-cross">EMA trend · 9 / 21</option><option value="sma-cross">SMA trend · 20 / 50</option><option value="rsi-reversal">RSI reversal · 14 period</option><option value="macd-cross">MACD · 12 / 26 / 9</option><option value="bollinger-reversal">Bollinger bands · 20 / 2σ</option><option value="stochastic-reversal">Stochastic · 14 period</option><option value="breakout">20-candle range breakout</option><option value="atr-breakout">ATR-buffered breakout</option><option value="inside-bar">Inside-bar compression</option><option value="engulfing">Engulfing candle</option><option value="candle-streak">Three-candle momentum</option><option value="donchian-midline">Donchian channel bias</option></select><small className="field-hint">The engine evaluates OHLC candles and technical conditions, not just tick direction.</small></div>
              <div className="field-group"><label>DATA MODE</label><div className="direction-toggle"><button className={runMode === 'demo' ? 'selected-rise' : ''} onClick={() => setRunMode('demo')}>Demo mode</button><button className={runMode === 'live' ? 'selected-fall' : ''} onClick={() => setRunMode('live')}>Live market data</button></div><small className="field-hint">{runMode === 'live' ? `${marketTicks.length} live observations buffered. Historical testing only; no broker orders.` : 'Uses the built-in sample sequence. No market connection required.'}</small></div>
              <div className="rule-description"><div className="rule-description-icon"><Zap size={16}/></div><div><strong>{ruleMeta[strategy.ruleType].label}</strong><span>{ruleMeta[strategy.ruleType].description}</span></div></div>
              <div className="two-fields"><div className="field-group"><label>DIRECTION</label><div className="direction-toggle"><button className={strategy.direction === 'rise' ? 'selected-rise' : ''} onClick={() => updateStrategy({direction:'rise'})}><ArrowUpRight size={15}/> Rise</button><button className={strategy.direction === 'fall' ? 'selected-fall' : ''} onClick={() => updateStrategy({direction:'fall'})}><ArrowDownRight size={15}/> Fall</button></div></div><div className="field-group"><label>OUTCOME HORIZON</label><div className="number-field"><input type="number" min="1" max="10" value={strategy.duration} onChange={e => updateStrategy({duration:Math.max(1,Math.min(10,Number(e.target.value)))})}/><span>candles</span></div></div></div>
              <div className="two-fields"><div className="field-group"><label>REFERENCE STAKE</label><div className="number-field stake-field"><span>$</span><input type="number" min="0.1" max="100" step="0.1" value={strategy.stake} onChange={e => updateStrategy({stake:Math.max(.1,Math.min(100,Number(e.target.value)))})}/><span>USD</span></div></div><div className="field-group"><label>MAXIMUM DEMO CAP</label><div className="number-field stake-field"><span>$</span><input type="number" min="0.1" max="100" step="0.1" value={strategy.maxStake} onChange={e => updateStrategy({maxStake:Math.max(.1,Math.min(100,Number(e.target.value)))})}/><span>USD</span></div></div></div><small className="field-hint">Reference values only. Testing a rule does not place orders.</small>
              <div className="field-group"><label>MAXIMUM TESTS PER SESSION</label><div className="number-field"><input type="number" min="1" max="100" value={strategy.maxTestsPerSession} onChange={e => updateStrategy({maxTestsPerSession:Math.max(1,Math.min(100,Number(e.target.value)))})}/><span>tests</span></div></div>
              <div className="builder-actions"><button className="button button-secondary" onClick={saveStrategy}><Check size={15}/> Save strategy</button><button className="button button-primary run-button" onClick={runSimulation} disabled={running || sessionStopped || sessionTestCount >= strategy.maxTestsPerSession}><Play size={15} fill="currentColor"/>{running ? 'Testing…' : 'Test rule'}</button></div>
              <div className="builder-actions session-actions"><button className="button button-secondary" onClick={() => {setSessionStopped(true);setRunMessage('Session stopped manually. Reset to run more tests.')}}><Square size={13}/> Stop session</button><button className="button button-secondary" onClick={() => {setSessionTestCount(0);setSessionStopped(false);setRunMessage('Session reset. Ready for another test.')}}>Reset session</button></div>
              <div className="run-message"><span className="message-dot"/>{runMessage}</div>
            </section>}
          </div>}
          {activeTab === 'Simulation lab' && lastRunReport && <section className="panel backtest-report"><div className="panel-heading"><div><div className="panel-kicker">LATEST HISTORICAL TEST · NOT A LIVE FORECAST</div><h2>Backtest report</h2></div><span className={lastRunReport.quality==='strong'?'report-quality strong':lastRunReport.quality==='usable'?'report-quality usable':'report-quality limited'}>{lastRunReport.quality.toUpperCase()} SAMPLE</span></div><div className="report-headline"><strong>{lastRunReport.signal?'RULE CONDITION ACTIVE':'NO CURRENT RULE SIGNAL'}</strong><span>{lastRunReport.summary}</span></div><div className="report-metrics"><div><small>HISTORICAL FOLLOW-THROUGH</small><strong>{lastRunReport.resolved?lastRunReport.percent+'%':'—'}</strong><span>{lastRunReport.favorable}/{lastRunReport.resolved} resolved signals</span></div><div><small>RULE TRIGGERS</small><strong>{lastRunReport.signals}</strong><span>Across {lastRunReport.candles} candles</span></div><div><small>OBSERVATIONS</small><strong>{lastRunReport.observations}</strong><span>{lastRunReport.horizon}-candle horizon</span></div><div><small>PRICE CHANGE</small><strong className={lastRunReport.changePercent>=0?'positive-text':'negative-text'}>{lastRunReport.changePercent>=0?'+':''}{lastRunReport.changePercent.toFixed(2)}%</strong><span>Across supplied sample</span></div></div><div className="report-indicator"><span>Latest indicator reading</span><strong>{lastRunReport.indicator}</strong></div><p className="billing-footnote">Follow-through is the percentage of historical signals whose price moved in the selected direction over the chosen horizon. It is not a win rate, profitability estimate or guarantee. Signals without a fully observed future horizon are excluded.</p></section>}
          {(activeTab === 'Strategy builder' || activeTab === 'Simulation lab') && <section className="panel sequence-panel"><div className="panel-heading"><div><div className="panel-kicker">SIMULATION INPUT</div><h2>Price observations & rule run</h2></div><button className="text-action" onClick={() => setTickSequence(sampleTicks)}>Restore demo data</button></div><div className="lab-rule-strip"><span className="lab-rule-icon"><Activity size={17}/></span><div><strong>{ruleMeta[strategy.ruleType].label} · {strategy.direction === 'rise' ? 'Bullish' : 'Bearish'}</strong><small>OHLC aggregation · 3 observations per candle · {strategy.duration}-candle evaluation horizon</small></div><button className="text-action" onClick={() => setActiveTab('Strategy builder')}>Edit rule <ChevronRight size={14}/></button></div><div className="mode-switch"><button className={runMode === 'demo' ? 'active' : ''} onClick={() => setRunMode('demo')}>Demo mode</button><button className={runMode === 'live' ? 'active' : ''} onClick={() => setRunMode('live')}>Live market data</button></div>{runMode === 'demo' ? <><p className="sequence-help">Paste historical price observations separated by commas or spaces. Ricom groups each three observations into an OHLC candle, then evaluates your selected technical rule.</p><textarea className="tick-input" value={tickSequence} onChange={e => setTickSequence(e.target.value)} rows={3} spellCheck={false}/><div className="sequence-foot"><span>{tickSequence.split(/[，,\s]+/).filter(Boolean).length} price observations · {buildCandles(tickSequence.split(/[，,\s]+/).filter(Boolean).map(Number),3).length} candles</span><span>Demo data · no broker orders</span></div></> : <><p className="sequence-help">Ricom converts the latest Deriv observations into OHLC candles and evaluates the selected indicator rule. This is historical analysis, not a prediction or live trade.</p><div className="live-buffer">{marketTicks.length} live observations · {buildCandles(marketTicks,3).length} candles formed · {buildCandles(marketTicks,3).length >= 9 ? 'Ready to analyse' : 'Waiting for more history'}</div></>}<div className="builder-actions"><button className="button button-primary" onClick={runSimulation} disabled={running}>{running ? 'Analysing…' : 'Run candle analysis'}</button><button className="button button-secondary" onClick={() => setActiveTab('Strategy builder')}>Tune strategy</button></div>{tests[0] && <div className="lab-result"><div><span>LATEST RESULT</span><strong className={tests[0].result === 'signal' ? 'positive-text' : ''}>{tests[0].result === 'signal' ? 'RULE ACTIVE' : 'NO SIGNAL'}</strong></div><div><span>HISTORICAL FOLLOW-THROUGH</span><strong>{tests[0].directionalPercent}%</strong></div><div><span>RESOLVED SIGNALS</span><strong>{tests[0].favorableSignals}/{tests[0].resolvedSignals}</strong></div></div>}<div className="run-message"><span className="message-dot"/>{runMessage}</div></section>}
          {(activeTab === 'Overview' || activeTab === 'Trade history') && <div className={`lower-grid ${activeTab === 'Trade history' ? 'history-only' : ''}`}><section className={`panel history-panel ${activeTab === 'Trade history' ? 'history-full' : ''}`}><div className="panel-heading"><div><div className="panel-kicker">LATEST ACTIVITY</div><h2>Rule test history</h2></div><div className="history-actions"><button className="text-action" onClick={exportHistory} disabled={!tests.length}><Download size={13}/> Export CSV</button><button className="text-action" onClick={() => setActiveTab('Trade history')}>View all <ChevronRight size={14}/></button></div></div>{tests.length ? <div className="trade-table"><div className="trade-row trade-header"><span>RESULT</span><span>DIRECTION</span><span>MATCH</span><span>CANDLES</span><span>TIME</span></div>{(activeTab === 'Trade history' ? tests : tests.slice(0,6)).map(test => <div className="trade-row" key={test.id}><span className="trade-outcome"><span className={test.result === 'signal' ? 'win-dot' : 'loss-dot'}/>{test.result === 'signal' ? 'Rule match' : 'No signal'}<small>{test.strategyName} · {test.ruleType} · {test.marketSymbol} · {test.sourceMode.toUpperCase()}</small><small>{test.evaluatedSignals} signals · {test.favorableSignals}/{test.resolvedSignals} follow-through</small></span><span>{test.direction === 'rise' ? 'Rise' : 'Fall'}</span><span>{test.directionalPercent}%</span><span>{test.movesChecked}</span><span>{test.time}</span></div>)}</div> : <div className="empty-state"><div className="empty-icon"><BarChart3 size={20}/></div><strong>No tests run yet</strong><span>{session ? 'Your saved tests will appear here.' : 'Sign in to save test history across devices.'}</span></div>}{activeTab === 'Trade history' && historyHasMore && <button className="button button-secondary" onClick={loadMoreHistory} disabled={historyLoadingMore}>{historyLoadingMore ? 'Loading…' : 'Load older tests'}</button>}</section>
            {activeTab === 'Overview' && <section className="panel saved-panel"><div className="panel-heading"><div><div className="panel-kicker">YOUR CONFIGURATIONS</div><h2>Saved strategies</h2></div><button className="icon-btn" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={17}/></button></div>{strategies.length ? strategies.slice(0,4).map(item => <div className="saved-strategy-row" key={item.id}><button className="saved-strategy" onClick={() => {setStrategy(item);setActiveTab('Strategy builder')}}><div className="saved-strategy-icon"><Code2 size={16}/></div><div><strong>{item.name}</strong><small>{item.direction.toUpperCase()} · {item.ruleType || 'ema-cross'} · {item.duration} candles</small></div><ChevronRight size={15}/></button><button className="icon-btn saved-delete" title={`Delete ${item.name}`} aria-label={`Delete ${item.name}`} onClick={() => void deleteStrategy(item)}><Trash2 size={14}/></button></div>) : <div className="empty-state compact"><div className="empty-icon"><BookOpen size={19}/></div><strong>No saved strategies</strong><span>Save your configuration to keep it here.</span></div>}<button className="new-strategy-link" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={14}/> Create a strategy</button></section>}</div>}
          </>)}
          {activeTab === 'Plans & billing' && <footer className="footer"><span>RICOM <b>STRATEGY LAB</b> <span className="footer-version">v0.2.0</span></span><span><ShieldCheck size={13}/> Simulation only · Payments pending verification</span><span>Designed and built by spriggaun86</span></footer>}
          {activeTab !== 'Plans & billing' && <footer className="footer"><span>RICOM <b>STRATEGY LAB</b> <span className="footer-version">v0.2.0</span></span><span><ShieldCheck size={13}/> {hasProAccess ? 'Research tools and Deriv trading access' : 'Offline rule testing · No broker execution'}</span><span>Designed and built by spriggaun86</span></footer>}
        </div>
      </main>
      <div className="spriggo-ai">
        {assistantOpen && <section className="spriggo-panel" aria-label="Spriggo AI assistant">
          <div className="spriggo-head">
            <div className="spriggo-avatar"><Sparkles size={16}/></div>
            <div><strong>Spriggo AI</strong><small>{isAdmin ? 'Administrator research copilot' : 'Ricom strategy assistant'}</small></div>
            {isAdmin && <span className="spriggo-admin-badge">ADMIN MODE</span>}
            <button className="icon-btn" onClick={() => setAssistantOpen(false)} aria-label="Close Spriggo AI"><X size={17}/></button>
          </div>
          <div className="spriggo-messages" role="log" aria-live="polite" aria-relevant="additions text">
            {!assistantMessages.length && <div className="spriggo-welcome"><Bot size={23}/><strong>{isAdmin ? 'Ready to review Ricom.' : 'What are we working on?'}</strong><span>{isAdmin ? 'I can audit a strategy, compare rule settings and explain the evidence. I cannot execute trades.' : 'Ask about your strategy rules, market observations or how Ricom works.'}</span></div>}
            {!assistantMessages.length && <div className="spriggo-quick-prompts">
              <button type="button" onClick={() => setAssistantInput('Audit my current strategy. Identify weak settings and what evidence is missing.')}>Audit my strategy</button>
              <button type="button" onClick={() => setAssistantInput('Compare my current rule with two alternatives and explain the trade-offs.')}>Compare strategies</button>
              {isAdmin && <button type="button" onClick={() => setAssistantInput('As Ricom admin, recommend cautious demo-only settings for the current market sample. Show evidence, sample size and invalidation conditions.')}>Admin strategy review</button>}
              {isAdmin && <button type="button" onClick={() => setAssistantInput('Give me a prioritized technical and operational audit of Spriggo and its strategy recommendation process.')}>Audit Spriggo</button>}
            </div>}
            {assistantMessages.map((item, index) => <div className={`spriggo-message ${item.role}`} key={index}><span>{item.role === 'user' ? 'YOU' : 'SPRIGGO AI'}</span>{item.role === 'assistant' ? <AssistantMarkdown content={item.content}/> : <p>{item.content}</p>}</div>)}
            {assistantBusy && <div className="spriggo-typing"><span className="spriggo-typing-dots"><i/><i/><i/></span> Spriggo is thinking…</div>}
            <div ref={assistantMessagesEndRef} className="spriggo-scroll-anchor" />
          </div>
          <form className="spriggo-form" onSubmit={handleAssistantSubmit}>
            <input value={assistantInput} onChange={event => setAssistantInput(event.target.value)} maxLength={1600} placeholder="Ask Spriggo about your strategy, settings or market data…" aria-label="Message Spriggo AI" disabled={assistantBusy}/>
            <button className="button button-primary" type="submit" disabled={assistantBusy || !assistantInput.trim()} aria-label="Send message"><Send size={15}/></button>
          </form>
          <div className="spriggo-disclaimer">Research only · No orders, guaranteed signals or real-money stake advice</div>
        </section>}
        <button className="spriggo-launcher" onClick={() => setAssistantOpen(open => !open)} aria-expanded={assistantOpen}>
          <Sparkles size={17}/><span>Ask Spriggo</span>
        </button>
      </div>
      {authOpen && <div className="modal-backdrop" onClick={() => setAuthOpen(false)}>
        <div ref={authDialogRef} className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-describedby="auth-description" tabIndex={-1} onClick={e => e.stopPropagation()}>
          <button type="button" className="modal-close icon-btn" aria-label="Close" onClick={() => setAuthOpen(false)}><X size={18}/></button>
          <div className="brand modal-brand"><div className="brand-mark"><Activity size={19}/></div><span>ricom<span className="brand-dot">.</span></span></div>
          <h2 id="auth-title">{authTitle}</h2>
          <p id="auth-description">{authSubtitle}</p>
          <form onSubmit={authenticate}>
            {authView === 'otp' && <>
              <label htmlFor="auth-otp">EMAIL CONFIRMATION CODE</label>
              <input id="auth-otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={emailOtp} onChange={e => setEmailOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="123456"/>
            </>}
            {(authView === 'signin' || authView === 'signup' || authView === 'reset') && <>
              <label htmlFor="auth-email">EMAIL ADDRESS</label>
              <input id="auth-email" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/>
            </>}
            {(authView === 'signin' || authView === 'signup' || authView === 'recovery') && <>
              <label htmlFor="auth-password">{authView === 'recovery' ? 'NEW PASSWORD' : 'PASSWORD'}</label>
              <input id="auth-password" type="password" autoComplete={authView === 'signin' ? 'current-password' : 'new-password'} required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters"/>
            </>}
            <button className="button button-primary auth-submit" disabled={authBusy}>{authBusy ? 'Please wait…' : authSubmitLabel}</button>
          </form>
          {authMessage && <div className="auth-message" role="status" aria-live="polite">{authMessage}</div>}
          {authView === 'signin' && <div className="auth-switch"><button type="button" onClick={() => { setAuthMode('reset'); setAuthMessage('') }}>Forgot your password?</button></div>}
          {(authView === 'signin' || authView === 'signup') && <div className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to Ricom?'} <button type="button" onClick={() => { setAuthMode(authMode === 'signup' ? 'signin' : 'signup'); setAuthMessage('') }}>{authMode === 'signup' ? 'Sign in' : 'Create account'}</button></div>}
          {authView === 'reset' && <div className="auth-switch"><button type="button" onClick={() => { setAuthMode('signin'); setAuthMessage('') }}>Back to sign in</button></div>}
          {authView === 'otp' && <div className="auth-switch"><button type="button" onClick={() => void resendCode()} disabled={authBusy}>Resend code</button> · <button type="button" onClick={() => { setAwaitingEmailOtp(false); setEmailOtp(''); setAuthMode('signin'); setAuthMessage('') }}>Back to sign in</button></div>}
          <small className="auth-note">Account access syncs your strategy settings and plan status. Connect Deriv from Settings after signing in.</small>
          <button type="button" className="button button-secondary auth-submit" onClick={() => { setAuthMode('signin'); setAuthMessage('Sign in to Ricom first. Then open Settings and select Connect Deriv.') }}>Connect Deriv</button>
        </div>
      </div>}
    </div>
  )
}
