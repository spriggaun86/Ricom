import { useMemo, useState } from 'react'
import { Activity, Bot, CircleDollarSign, GitBranch, Info, Layers3, Play, Save, ShieldCheck, SlidersHorizontal, Workflow } from 'lucide-react'
import { getLastDigit } from '../lib/lastDigitAnalyzer'
import './BotBuilder.css'

type Props = { ticks: number[]; decimals: number; marketName: string; marketSymbol: string; feedFresh: boolean }
type Contract = 'DIGITMATCH' | 'DIGITDIFF' | 'DIGITOVER' | 'DIGITUNDER'
type BotConfig = {
  id: string; name: string; contract: Contract; barrier: number; window: number; comparison: 'below' | 'above'; threshold: number
  stake: number; duration: number; dailyLoss: number; maxTrades: number; maxLossStreak: number; market: string; symbol: string
}
const STORAGE_KEY = 'ricom.bot-builder.saved.v1'
const contractName: Record<Contract, string> = { DIGITMATCH: 'Matches', DIGITDIFF: 'Differs', DIGITOVER: 'Over', DIGITUNDER: 'Under' }
const windows = [25, 50, 100, 250, 500]
function readSaved(): BotConfig[] {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(value)) return []
    return value.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string' && ['DIGITMATCH','DIGITDIFF','DIGITOVER','DIGITUNDER'].includes(item.contract)).slice(0, 12)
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

export default function BotBuilder({ ticks, decimals, marketName, marketSymbol, feedFresh }: Props) {
  const [name, setName] = useState('My digit strategy')
  const [contract, setContract] = useState<Contract>('DIGITOVER')
  const [barrier, setBarrier] = useState(5)
  const [windowSize, setWindowSize] = useState(50)
  const [comparison, setComparison] = useState<'below' | 'above'>('below')
  const [threshold, setThreshold] = useState(35)
  const [stake, setStake] = useState('0.35')
  const [duration, setDuration] = useState('1')
  const [dailyLoss, setDailyLoss] = useState('5')
  const [maxTrades, setMaxTrades] = useState('20')
  const [maxLossStreak, setMaxLossStreak] = useState('3')
  const [savedBots, setSavedBots] = useState<BotConfig[]>(readSaved)
  const [message, setMessage] = useState('')
  const [report, setReport] = useState<{samples:number;matches:number;latestShare:number;currentCondition:boolean}|null>(null)

  const digits = useMemo(() => ticks.filter(Number.isFinite).slice(-500).map(value => getLastDigit(value, decimals)).filter((value): value is number => value !== null), [ticks, decimals])
  const recentDigits = digits.slice(-windowSize)
  const currentShare = eventShare(recentDigits, contract, barrier)
  const currentCondition = recentDigits.length === windowSize && (comparison === 'below' ? currentShare <= threshold : currentShare >= threshold)
  const valid = name.trim().length > 0 && Number(stake) >= 0.35 && Number(stake) <= 10 && Number.isFinite(Number(stake)) && Number(duration) >= 1 && Number(duration) <= 10 && Number.isInteger(Number(duration)) && Number(dailyLoss) > 0 && Number(dailyLoss) <= 100 && Number(maxTrades) >= 1 && Number(maxTrades) <= 100 && Number.isInteger(Number(maxTrades)) && Number(maxLossStreak) >= 1 && Number(maxLossStreak) <= 10 && Number.isInteger(Number(maxLossStreak))

  const config = (): BotConfig => ({
    id: crypto.randomUUID(), name: name.trim().slice(0, 60), contract, barrier, window: windowSize, comparison, threshold,
    stake: Number(stake), duration: Number(duration), dailyLoss: Number(dailyLoss), maxTrades: Number(maxTrades),
    maxLossStreak: Number(maxLossStreak), market: marketName, symbol: marketSymbol,
  })
  const saveBot = () => {
    if (!valid) { setMessage('Check the bot name, stake, duration and risk limits.'); return }
    const next = config()
    const updated = [next, ...savedBots].slice(0, 12)
    setSavedBots(updated)
    try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(updated)); setMessage('Bot configuration saved in this browser session.') }
    catch { setMessage('Could not save this bot in the current browser session.') }
    setReport(null)
  }
  const loadBot = (bot: BotConfig) => {
    setName(bot.name); setContract(bot.contract); setBarrier(bot.barrier); setWindowSize(bot.window); setComparison(bot.comparison)
    setThreshold(bot.threshold); setStake(String(bot.stake)); setDuration(String(bot.duration)); setDailyLoss(String(bot.dailyLoss))
    setMaxTrades(String(bot.maxTrades)); setMaxLossStreak(String(bot.maxLossStreak)); setMessage('Loaded ' + bot.name); setReport(null)
  }
  const testRule = () => {
    if (!valid) { setMessage('Check the bot settings before testing.'); return }
    if (digits.length < windowSize) { setMessage('Collect more live ticks before testing this rule.'); return }
    let matches = 0
    let samples = 0
    if (digits.length === windowSize) {
      samples = 1
      if (currentCondition) matches = 1
    }
    for (let index = windowSize; index < digits.length; index += 1) {
      const share = eventShare(digits.slice(index - windowSize, index), contract, barrier)
      const triggered = comparison === 'below' ? share <= threshold : share >= threshold
      if (triggered) matches += 1
      samples += 1
    }
    setReport({ samples, matches, latestShare: currentShare, currentCondition })
    setMessage('Historical rule check complete. No contract was purchased.')
  }
  const deleteBot = (id: string) => {
    const updated = savedBots.filter(bot => bot.id !== id)
    setSavedBots(updated)
    try { window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(updated)) } catch { /* session storage is optional */ }
  }

  return (
    <section className="panel bot-builder-panel">
      <div className="panel-heading bot-builder-heading">
        <div><div className="panel-kicker">RICOM AUTOMATION STUDIO</div><h2>Visual bot builder</h2><p className="bot-builder-subtitle">Connect the blocks. Define the rules. Test before you risk funds.</p></div>
        <span className="bot-builder-status"><Workflow size={13}/> NO-CODE WORKSPACE</span>
      </div>
      <div className="bot-builder-topline">
        <div><span className="bot-builder-dot"/><strong>{marketName}</strong><small>{marketSymbol} · {feedFresh ? 'Live feed connected' : 'Waiting for live feed'}</small></div>
        <label>BOT NAME<input value={name} maxLength={60} onChange={event => setName(event.target.value)} /></label>
      </div>
      <div className="bot-builder-layout">
        <div className="bot-block-workspace">
          <div className="bot-workspace-head"><div><Layers3 size={15}/><strong>STRATEGY WORKSPACE</strong></div><span>6 connected blocks</span></div>
          <div className="bot-block-stack">
            <article className="bot-block bot-block-start"><div className="bot-block-label"><span>01</span><strong><Play size={13}/> START BOT</strong><small>Entry point</small></div><div className="bot-block-content"><b>When a new market tick arrives</b><p>Read the latest selected Deriv quote and update the observation window.</p></div></article>
            <div className="bot-block-connector"/>
            <article className="bot-block bot-block-market"><div className="bot-block-label"><span>02</span><strong><Activity size={13}/> MARKET</strong><small>Instrument</small></div><div className="bot-block-content"><b>{marketName}</b><p>{marketSymbol} · Uses the selected live market feed.</p></div></article>
            <div className="bot-block-connector"/>
            <article className="bot-block bot-block-contract"><div className="bot-block-label"><span>03</span><strong><SlidersHorizontal size={13}/> CONTRACT TYPE</strong><small>Digit contract</small></div><div className="bot-block-content bot-block-fields">
              <label>CONTRACT<select value={contract} onChange={event => { setContract(event.target.value as Contract); setReport(null) }}><option value="DIGITMATCH">Matches</option><option value="DIGITDIFF">Differs</option><option value="DIGITOVER">Over</option><option value="DIGITUNDER">Under</option></select></label>
              <label>BARRIER / DIGIT<select value={barrier} onChange={event => { setBarrier(Number(event.target.value)); setReport(null) }}>{Array.from({length:10},(_,digit)=><option key={digit} value={digit}>{digit}</option>)}</select></label>
            </div></article>
            <div className="bot-block-connector"/>
            <article className="bot-block bot-block-condition"><div className="bot-block-label"><span>04</span><strong><GitBranch size={13}/> ENTRY CONDITION</strong><small>Research rule</small></div><div className="bot-block-content">
              <div className="bot-condition-line"><span>Look at last</span><select value={windowSize} onChange={event => { setWindowSize(Number(event.target.value)); setReport(null) }}>{windows.map(size=><option key={size} value={size}>{size} ticks</option>)}</select><span>and check observed {contractName[contract]} {barrier} share is</span></div>
              <div className="bot-condition-line"><select value={comparison} onChange={event => { setComparison(event.target.value as 'below'|'above'); setReport(null) }}><option value="below">at or below</option><option value="above">at or above</option></select><input aria-label="Observed share threshold percent" type="number" min="0" max="100" value={threshold} onChange={event => { setThreshold(Math.max(0,Math.min(100,Number(event.target.value)))); setReport(null) }}/><span>%</span></div>
              <p>Uses past observations as a rule filter only. It does not estimate the next tick's chance.</p>
            </div></article>
            <div className="bot-block-connector"/>
            <article className="bot-block bot-block-order"><div className="bot-block-label"><span>05</span><strong><CircleDollarSign size={13}/> TRADE PARAMETERS</strong><small>Order settings</small></div><div className="bot-block-content bot-block-fields">
              <label>STAKE (DEMO CURRENCY)<input type="number" min="0.35" step="0.01" value={stake} onChange={event => setStake(event.target.value)}/></label>
              <label>DURATION (TICKS)<input type="number" min="1" max="10" value={duration} onChange={event => setDuration(event.target.value)}/></label>
            </div></article>
            <div className="bot-block-connector"/>
            <article className="bot-block bot-block-risk"><div className="bot-block-label"><span>06</span><strong><ShieldCheck size={13}/> RISK GUARDS</strong><small>Stop conditions</small></div><div className="bot-block-content bot-block-fields bot-risk-fields">
              <label>DAILY LOSS LIMIT<input type="number" min="0.01" step="0.01" value={dailyLoss} onChange={event => setDailyLoss(event.target.value)}/></label>
              <label>MAX CONTRACTS / DAY<input type="number" min="1" max="100" step="1" value={maxTrades} onChange={event => setMaxTrades(event.target.value)}/></label>
              <label>STOP AFTER LOSSES<input type="number" min="1" max="10" step="1" value={maxLossStreak} onChange={event => setMaxLossStreak(event.target.value)}/></label>
            </div></article>
            <div className="bot-block-connector"/>
            <div className="bot-block-loop"><GitBranch size={13}/> Repeat block preview · execution remains disabled until the Deriv digit-order adapter is verified.</div>
          </div>
        </div>
        <aside className="bot-builder-sidebar">
          <div className="bot-live-check"><div className="bot-live-check-head"><span>RULE MONITOR</span><span className={feedFresh ? 'is-live' : ''}>{feedFresh ? 'LIVE' : 'OFFLINE'}</span></div><strong>{recentDigits.length ? currentShare.toFixed(1) + '%' : '—'}</strong><small>Observed {contractName[contract]} {barrier} share in last {windowSize} ticks</small><div className={currentCondition ? 'bot-condition-status matched' : 'bot-condition-status'}>{currentCondition ? 'Condition currently matches' : 'Condition not currently matched'}</div></div>
          <div className="bot-action-card"><h3>TEST & SAVE</h3><p>Run the entry rule across the available recent tick sample. This counts rule matches only; it does not calculate hypothetical profit or win rate.</p><button type="button" className="bot-primary-action" onClick={testRule} disabled={!feedFresh || !valid || digits.length < windowSize}><Play size={14}/> Test rule on history</button><button type="button" className="bot-secondary-action" onClick={saveBot} disabled={!valid}><Save size={14}/> Save bot configuration</button>{message && <div className="bot-builder-message" role="status">{message}</div>}</div>
          {report && <div className="bot-report-card"><span>HISTORICAL RULE CHECK</span><div><strong>{report.matches}</strong><small>matches</small></div><p>{report.samples} rolling windows checked. The rule matched {report.samples ? (report.matches / report.samples * 100).toFixed(1) : '0.0'}% of those windows. Latest sample share: {report.latestShare.toFixed(1)}%.</p><small>No trades or P/L were simulated.</small></div>}
          <div className="bot-risk-note"><Info size={15}/><p>Demo-first: this builder currently creates and checks strategy configurations only. It does not send Deriv orders. No digit pattern guarantees a profitable contract.</p></div>
        </aside>
      </div>
      <div className="bot-saved-section"><div className="bot-saved-heading"><h3><Bot size={15}/> SAVED BOT CONFIGURATIONS</h3><span>{savedBots.length} / 12</span></div>
        {savedBots.length ? <div className="bot-saved-list">{savedBots.map(bot=><div className="bot-saved-row" key={bot.id}><div><strong>{bot.name}</strong><small>{bot.market} · {contractName[bot.contract]} {bot.barrier} · {bot.stake} stake</small></div><button type="button" onClick={()=>loadBot(bot)}>Load</button><button type="button" className="bot-delete" onClick={()=>deleteBot(bot.id)} aria-label={'Delete '+bot.name}>×</button></div>)}</div> : <p className="bot-empty">No saved bots yet. Configure the blocks and save your first strategy.</p>}
      </div>
    </section>
  )
}
