import { useEffect, useMemo, useState } from 'react'
import {
  Activity, ArrowDownRight, ArrowUpRight, BarChart3, Bell, BookOpen,
  Check, ChevronDown, ChevronRight, CircleHelp, Clock3, Code2, Command,
  Crosshair, FlaskConical, Gauge, LayoutDashboard, LogOut, Menu, Play,
  Plus, Radio, Settings2, ShieldCheck, SlidersHorizontal, Sparkles,
  TrendingUp, Wallet, X, Zap
} from 'lucide-react'
import { isSupabaseConfigured, supabase } from './lib/supabase'

type Strategy = {
  id: string
  name: string
  market: string
  direction: 'rise' | 'fall'
  stake: number
  duration: number
  tickWindow: number
  threshold: number
  created_at?: string
}

type Trade = {
  id: string
  direction: 'rise' | 'fall'
  stake: number
  result: 'win' | 'loss'
  pnl: number
  time: string
}

const starter: Strategy = {
  id: 'draft',
  name: 'Momentum observation',
  market: 'Synthetic demo market',
  direction: 'rise',
  stake: 1,
  duration: 5,
  tickWindow: 10,
  threshold: 60,
}

const money = (n: number) => `${n < 0 ? '-' : '+'}$${Math.abs(n).toFixed(2)}`

export default function App() {
  const [session, setSession] = useState<any>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'signin' | 'signup'>('signup')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [authMessage, setAuthMessage] = useState('')
  const [activeTab, setActiveTab] = useState('Overview')
  const [strategy, setStrategy] = useState<Strategy>(starter)
  const [strategies, setStrategies] = useState<Strategy[]>([])
  const [trades, setTrades] = useState<Trade[]>([])
  const [running, setRunning] = useState(false)
  const [runMessage, setRunMessage] = useState('Ready for a demo run')
  const [balance, setBalance] = useState(1000)
  const [startingBalance, setStartingBalance] = useState(1000)
  const [mobileNav, setMobileNav] = useState(false)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !session?.user) return
    let alive = true
    const load = async () => {
      const { data } = await supabase.from('strategies').select('*').order('updated_at', { ascending: false })
      if (alive && data?.length) {
        const mapped = data.map((row: any) => ({ id: row.id, ...row.config, name: row.name, market: row.market || 'Synthetic demo market' })) as Strategy[]
        setStrategies(mapped)
        setStrategy(mapped[0])
      }
    }
    void load()
    return () => { alive = false }
  }, [session])

  const wins = trades.filter(t => t.result === 'win').length
  const losses = trades.length - wins
  const pnl = trades.reduce((sum, t) => sum + t.pnl, 0)
  const winRate = trades.length ? Math.round(wins / trades.length * 100) : 0
  const nav = [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Strategy builder', icon: SlidersHorizontal },
    { label: 'Simulation lab', icon: FlaskConical },
    { label: 'Trade history', icon: BarChart3 },
  ]

  const updateStrategy = (patch: Partial<Strategy>) => setStrategy(current => ({ ...current, ...patch }))

  const saveStrategy = async () => {
    const config = {
      direction: strategy.direction, stake: strategy.stake, duration: strategy.duration,
      tickWindow: strategy.tickWindow, threshold: strategy.threshold,
    }
    if (!supabase || !session?.user) {
      setStrategies(current => {
        const exists = current.some(item => item.id === strategy.id)
        return exists ? current.map(item => item.id === strategy.id ? strategy : item) : [strategy, ...current]
      })
      setRunMessage('Strategy saved in this session. Sign in to sync it to your account.')
      return
    }
    const payload = {
      user_id: session.user.id, name: strategy.name, broker: 'deriv',
      market: strategy.market, config, updated_at: new Date().toISOString(),
    }
    const result = strategy.id !== 'draft' && !strategy.id.startsWith('local-')
      ? await supabase.from('strategies').update(payload).eq('id', strategy.id).select().single()
      : await supabase.from('strategies').insert(payload).select().single()
    if (result.error) { setRunMessage(result.error.message); return }
    const saved = { ...strategy, id: result.data.id }
    setStrategy(saved)
    setStrategies(current => [saved, ...current.filter(item => item.id !== saved.id)])
    setRunMessage('Strategy saved securely to your account.')
  }

  const runSimulation = async () => {
    if (running) return
    setRunning(true)
    setRunMessage('Generating a synthetic demo sequence…')
    await new Promise(resolve => setTimeout(resolve, 850))
    const isWin = Math.random() > 0.48
    const payout = isWin ? strategy.stake * 0.82 : -strategy.stake
    const trade: Trade = {
      id: crypto.randomUUID(), direction: strategy.direction, stake: strategy.stake,
      result: isWin ? 'win' : 'loss', pnl: payout,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    }
    setTrades(current => [trade, ...current].slice(0, 30))
    setBalance(current => current + payout)
    setRunMessage('Demo run completed. This outcome is randomly simulated, not a market prediction.')
    if (supabase && session?.user) {
      const { data: run } = await supabase.from('simulation_runs').insert({
        user_id: session.user.id, strategy_id: strategy.id === 'draft' || strategy.id.startsWith('local-') ? null : strategy.id,
        market: strategy.market, status: 'completed', starting_balance: balance,
        ending_balance: balance + payout, total_trades: 1, winning_trades: isWin ? 1 : 0,
        losing_trades: isWin ? 0 : 1, net_profit: payout, started_at: new Date().toISOString(), finished_at: new Date().toISOString(),
      }).select().single()
      if (run?.id) await supabase.from('simulated_trades').insert({
        run_id: run.id, user_id: session.user.id, sequence_number: 1,
        direction: strategy.direction, stake: strategy.stake, duration_ticks: strategy.duration,
        outcome: isWin ? 'win' : 'loss', profit_loss: payout,
      })
    }
    setRunning(false)
  }

  const authenticate = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!supabase) { setAuthMessage('Authentication is not configured yet.'); return }
    setAuthBusy(true); setAuthMessage('')
    const result = authMode === 'signup'
      ? await supabase.auth.signUp({ email, password })
      : await supabase.auth.signInWithPassword({ email, password })
    setAuthBusy(false)
    setAuthMessage(result.error?.message || (authMode === 'signup' ? 'Check your email to confirm your account.' : 'Signed in successfully.'))
    if (!result.error && authMode === 'signin') setAuthOpen(false)
  }

  const signOut = async () => { await supabase?.auth.signOut(); setSession(null) }
  const chartPoints = useMemo(() => Array.from({ length: 34 }, (_, i) => 48 + Math.sin(i * .48) * 10 + Math.cos(i * .19) * 7 + Math.sin(i * .11) * 5), [])
  const chartPath = chartPoints.map((v, i) => `${(i / (chartPoints.length - 1)) * 100},${100 - v}`).join(' ')

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand"><div className="brand-mark"><Activity size={20}/></div><span>ricom<span className="brand-dot">.</span></span><button className="icon-btn mobile-close" onClick={() => setMobileNav(false)}><X size={18}/></button></div>
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace-switch"><div className="workspace-avatar">R</div><div><strong>Ricom Lab</strong><small>Personal workspace</small></div><ChevronDown size={15}/></div>
        <div className="nav-label">PLATFORM</div>
        <nav>{nav.map(item => <button key={item.label} className={`nav-item ${activeTab === item.label ? 'active' : ''}`} onClick={() => { setActiveTab(item.label); setMobileNav(false) }}><item.icon size={17}/><span>{item.label}</span>{item.label === 'Strategy builder' && <span className="nav-count">01</span>}</button>)}</nav>
        <div className="sidebar-bottom">
          <div className="security-card"><div className="security-icon"><ShieldCheck size={17}/></div><div><strong>Simulation mode</strong><small>Real orders are disabled</small></div><span className="status-dot"/></div>
          <button className="nav-item"><Settings2 size={17}/>Settings</button>
          <div className="profile-row"><div className="profile-avatar">{session?.user?.email?.[0]?.toUpperCase() || 'G'}</div><div className="profile-info"><strong>{session?.user?.email?.split('@')[0] || 'Guest user'}</strong><small>{session ? 'Account connected' : 'Local preview'}</small></div>{session ? <button className="icon-btn" title="Sign out" onClick={signOut}><LogOut size={16}/></button> : <button className="icon-btn" title="Sign in" onClick={() => setAuthOpen(true)}><ChevronRight size={17}/></button>}</div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation"/>}
      <main className="main-area">
        <header className="topbar"><div className="topbar-left"><button className="icon-btn mobile-menu" onClick={() => setMobileNav(true)}><Menu size={19}/></button><span className="breadcrumb">Workspace</span><ChevronRight size={14}/><strong>{activeTab}</strong></div><div className="topbar-right"><div className="live-indicator"><span/>SYSTEM OPERATIONAL</div><button className="icon-btn" title="Help"><CircleHelp size={17}/></button><button className="top-avatar" onClick={() => setAuthOpen(true)}>{session?.user?.email?.[0]?.toUpperCase() || 'G'}</button></div></header>

        <div className="content-wrap">
          <div className="page-heading"><div><div className="eyebrow"><span className="eyebrow-line"/>YOUR TRADING WORKSPACE</div><h1>{activeTab === 'Overview' ? 'Strategy command centre' : activeTab}</h1><p>Build your logic. Test your assumptions. Understand your results.</p></div><div className="heading-actions"><span className="demo-pill"><span/> DEMO ENVIRONMENT</span><button className="button button-primary" onClick={() => setActiveTab('Strategy builder')}><Plus size={16}/> New strategy</button></div></div>

          <div className="notice"><div className="notice-icon"><ShieldCheck size={17}/></div><div><strong>Simulation only</strong><span>Ricom currently generates synthetic demo outcomes. It does not connect to a broker or place real trades.</span></div><button className="notice-link" onClick={() => setRunMessage('Ricom simulation uses generated outcomes for interface testing only.')}>Learn more <ChevronRight size={14}/></button></div>

          <section className="stats-grid">
            <div className="stat-card"><div className="stat-top"><span>SIMULATED BALANCE</span><Wallet size={17}/></div><div className="stat-value">${balance.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})}</div><div className="stat-foot"><span className="neutral-tag">PAPER ACCOUNT</span><span>Start: ${startingBalance.toFixed(0)}</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>NET SIMULATED P/L</span><TrendingUp size={17}/></div><div className={`stat-value ${pnl >= 0 ? 'positive' : 'negative'}`}>{money(pnl)}</div><div className="stat-foot"><span className={pnl >= 0 ? 'positive-text' : 'negative-text'}>{trades.length ? 'Session result' : 'No trades yet'}</span><span>Since this session</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>DEMO WIN RATE</span><Crosshair size={17}/></div><div className="stat-value">{winRate}<small>%</small></div><div className="stat-foot"><span>{wins} wins / {losses} losses</span><span>Not predictive</span></div></div>
            <div className="stat-card"><div className="stat-top"><span>SIMULATED TRADES</span><Activity size={17}/></div><div className="stat-value">{trades.length.toString().padStart(2,'0')}</div><div className="stat-foot"><span>Current session</span><span>Max 30 displayed</span></div></div>
          </section>

          <div className="dashboard-grid">
            <section className="panel chart-panel"><div className="panel-heading"><div><div className="panel-kicker">MARKET OBSERVATION</div><h2>Demo price movement</h2></div><div className="chart-controls"><span className="synthetic-tag"><span/> SYNTHETIC</span><button className="select-like">Sample stream <ChevronDown size={14}/></button></div></div><div className="chart-summary"><strong>—</strong><span>Illustrative series</span><span className="chart-divider"/> <span>Not live market data</span></div><div className="chart-wrap"><div className="chart-y-labels"><span>100</span><span>75</span><span>50</span><span>25</span><span>0</span></div><svg className="chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Illustrative synthetic price movement chart"><defs><linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#a78bfa" stopOpacity=".22"/><stop offset="100%" stopColor="#a78bfa" stopOpacity="0"/></linearGradient></defs><path d={`M ${chartPath} L 100,100 L 0,100 Z`} fill="url(#chartFill)"/><polyline points={chartPath} fill="none" stroke="#a78bfa" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/></svg><div className="chart-x-labels"><span>Sample 01</span><span>Sample 08</span><span>Sample 16</span><span>Sample 24</span><span>Sample 34</span></div></div><div className="chart-foot"><span><i className="legend-line"/> Synthetic sample series</span><span>Generated for UI preview</span></div></section>

            <section className="panel builder-panel"><div className="panel-heading"><div><div className="panel-kicker">QUICK CONFIGURATION</div><h2>Strategy builder</h2></div><div className="builder-icon"><SlidersHorizontal size={17}/></div></div><div className="field-group"><label>STRATEGY NAME</label><input value={strategy.name} onChange={e => updateStrategy({name:e.target.value})} maxLength={80}/></div><div className="field-group"><label>MARKET SOURCE</label><div className="select-field"><Radio size={15}/><span>Synthetic demo market</span><span className="locked-label">DEMO</span></div></div><div className="field-group"><label>OBSERVATION WINDOW <b>{strategy.tickWindow} TICKS</b></label><input type="range" min="3" max="50" value={strategy.tickWindow} onChange={e => updateStrategy({tickWindow:Number(e.target.value)})}/><div className="range-ends"><span>3 ticks</span><span>50 ticks</span></div></div><div className="field-group"><label>ENTRY CONDITION</label><div className="condition-box"><div className="condition-icon"><Zap size={15}/></div><div><strong>Directional observation</strong><small>Illustrative threshold: {strategy.threshold}%</small></div><select value={strategy.threshold} onChange={e => updateStrategy({threshold:Number(e.target.value)})}><option value="55">55%</option><option value="60">60%</option><option value="65">65%</option><option value="70">70%</option><option value="75">75%</option></select></div></div><div className="two-fields"><div className="field-group"><label>DIRECTION</label><div className="direction-toggle"><button className={strategy.direction === 'rise' ? 'selected-rise' : ''} onClick={() => updateStrategy({direction:'rise'})}><ArrowUpRight size={15}/> Rise</button><button className={strategy.direction === 'fall' ? 'selected-fall' : ''} onClick={() => updateStrategy({direction:'fall'})}><ArrowDownRight size={15}/> Fall</button></div></div><div className="field-group"><label>DURATION</label><div className="number-field"><input type="number" min="1" max="100" value={strategy.duration} onChange={e => updateStrategy({duration:Math.max(1,Math.min(100,Number(e.target.value)))})}/><span>ticks</span></div></div></div><div className="field-group"><label>SIMULATED STAKE</label><div className="number-field stake-field"><span>$</span><input type="number" min="0.1" max="100" step="0.1" value={strategy.stake} onChange={e => updateStrategy({stake:Math.max(.1,Math.min(100,Number(e.target.value)))})}/><span>USD</span></div></div><div className="builder-actions"><button className="button button-secondary" onClick={saveStrategy}><Check size={15}/> Save strategy</button><button className="button button-primary run-button" onClick={runSimulation} disabled={running}><Play size={15} fill="currentColor"/>{running ? 'Simulating…' : 'Run demo'}</button></div><div className="run-message"><span className="message-dot"/>{runMessage}</div></section>
          </div>

          <div className="lower-grid"><section className="panel history-panel"><div className="panel-heading"><div><div className="panel-kicker">LATEST ACTIVITY</div><h2>Simulation history</h2></div><button className="text-action" onClick={() => setActiveTab('Trade history')}>View all <ChevronRight size={14}/></button></div>{trades.length ? <div className="trade-table"><div className="trade-row trade-header"><span>OUTCOME</span><span>DIRECTION</span><span>STAKE</span><span>TIME</span><span>RESULT</span></div>{trades.slice(0,5).map(trade => <div className="trade-row" key={trade.id}><span className="trade-outcome"><span className={trade.result === 'win' ? 'win-dot' : 'loss-dot'}/>{trade.result === 'win' ? 'Demo win' : 'Demo loss'}</span><span>{trade.direction === 'rise' ? 'Rise' : 'Fall'}</span><span>${trade.stake.toFixed(2)}</span><span>{trade.time}</span><strong className={trade.pnl >= 0 ? 'positive-text' : 'negative-text'}>{money(trade.pnl)}</strong></div>)}</div> : <div className="empty-state"><div className="empty-icon"><BarChart3 size={20}/></div><strong>No simulation activity yet</strong><span>Configure a strategy and run your first demo to see activity here.</span></div>}</section>
          <section className="panel saved-panel"><div className="panel-heading"><div><div className="panel-kicker">YOUR CONFIGURATIONS</div><h2>Saved strategies</h2></div><button className="icon-btn" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={17}/></button></div>{strategies.length ? strategies.slice(0,4).map(item => <button className="saved-strategy" key={item.id} onClick={() => {setStrategy(item);setActiveTab('Strategy builder')}}><div className="saved-strategy-icon"><Code2 size={16}/></div><div><strong>{item.name}</strong><small>{item.direction.toUpperCase()} · {item.duration} ticks · ${item.stake}</small></div><ChevronRight size={15}/></button>) : <div className="empty-state compact"><div className="empty-icon"><BookOpen size={19}/></div><strong>No saved strategies</strong><span>Save your configuration to keep it here.</span></div>}<button className="new-strategy-link" onClick={() => {setStrategy({...starter,id:'draft',name:'New strategy'});setActiveTab('Strategy builder')}}><Plus size={14}/> Create a strategy</button></section></div>

          <footer className="footer"><span>RICOM <b>STRATEGY LAB</b> <span className="footer-version">v0.1.0</span></span><span><ShieldCheck size={13}/> Simulation environment · No broker execution</span><span>Designed and built by spriggaun86</span></footer>
        </div>
      </main>

      {authOpen && <div className="modal-backdrop" onClick={() => setAuthOpen(false)}><div className="auth-modal" onClick={e => e.stopPropagation()}><button className="modal-close icon-btn" onClick={() => setAuthOpen(false)}><X size={18}/></button><div className="brand modal-brand"><div className="brand-mark"><Activity size={19}/></div><span>ricom<span className="brand-dot">.</span></span></div><h2>{authMode === 'signup' ? 'Create your workspace' : 'Welcome back'}</h2><p>Sign in to sync your strategies and simulation history.</p><form onSubmit={authenticate}><label>EMAIL ADDRESS</label><input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/><label>PASSWORD</label><input type="password" required minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 8 characters"/><button className="button button-primary auth-submit" disabled={authBusy}>{authBusy ? 'Please wait…' : authMode === 'signup' ? 'Create account' : 'Sign in'}</button></form>{authMessage && <div className="auth-message">{authMessage}</div>}<div className="auth-switch">{authMode === 'signup' ? 'Already have an account?' : 'New to Ricom?'} <button onClick={() => {setAuthMode(authMode === 'signup' ? 'signin' : 'signup');setAuthMessage('')}}>{authMode === 'signup' ? 'Sign in' : 'Create account'}</button></div><small className="auth-note">Account access is for strategy saving and simulation history only.</small></div></div>}
    </div>
  )
}