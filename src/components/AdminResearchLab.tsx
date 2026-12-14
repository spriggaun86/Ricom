import { useMemo, useState } from 'react'
import { Activity, AlertTriangle, Beaker, ClipboardList, Play, ShieldCheck } from 'lucide-react'

type Profile = { name: string; fast: number; slow: number; horizon: number; description: string }
type Result = { name: string; fast: number; slow: number; horizon: number; triggers: number; resolved: number; favorable: number; rate: number | null }

const profiles: Profile[] = [
  { name: 'Owner test profile A', fast: 5, slow: 13, horizon: 3, description: 'Faster momentum response' },
  { name: 'Owner test profile B', fast: 9, slow: 21, horizon: 3, description: 'Baseline moving-average pair' },
  { name: 'Owner test profile C', fast: 12, slow: 30, horizon: 5, description: 'Slower trend confirmation' },
]

function buildSyntheticPrices() {
  return Array.from({ length: 720 }, (_, i) =>
    100 + i * 0.004 + Math.sin(i / 7) * 1.2 + Math.sin(i / 23) * 1.8 + Math.cos(i / 3.7) * 0.22
  )
}

function evaluateProfile(prices: number[], profile: Profile): Result {
  const average = (end: number, length: number) => {
    const start = end - length + 1
    let total = 0
    for (let i = start; i <= end; i++) total += prices[i]
    return total / length
  }
  let triggers = 0, resolved = 0, favorable = 0
  for (let i = profile.slow - 1; i < prices.length - profile.horizon; i++) {
    const fastNow = average(i, profile.fast)
    const slowNow = average(i, profile.slow)
    const fastPrev = average(i - 1, profile.fast)
    const slowPrev = average(i - 1, profile.slow)
    const bullishCross = fastPrev <= slowPrev && fastNow > slowNow
    const bearishCross = fastPrev >= slowPrev && fastNow < slowNow
    if (!bullishCross && !bearishCross) continue
    triggers++
    const change = prices[i + profile.horizon] - prices[i]
    resolved++
    if ((bullishCross && change > 0) || (bearishCross && change < 0)) favorable++
  }
  return { ...profile, triggers, resolved, favorable, rate: resolved ? favorable / resolved * 100 : null }
}

export default function AdminResearchLab() {
  const prices = useMemo(buildSyntheticPrices, [])
  const [run, setRun] = useState(0)
  const [events, setEvents] = useState<string[]>(['Research lab opened · no broker connection'])
  const results = useMemo(() => profiles.map(profile => evaluateProfile(prices, profile)), [prices, run])
  const record = (message: string) => setEvents(current => [`${new Date().toLocaleTimeString()} · ${message}`, ...current].slice(0, 12))
  const runExperiment = () => { setRun(value => value + 1); record('Ran three-profile comparison on the same synthetic price path') }
  const best = results.reduce<Result | null>((current, item) => item.rate !== null && (!current || item.rate! > (current.rate ?? -1)) ? item : current, null)

  return <section className="admin-research-lab">
    <div className="panel admin-research-banner">
      <div>
        <div className="panel-kicker">OWNER-ONLY · ISOLATED RESEARCH SANDBOX</div>
        <h2><Beaker size={21}/> Admin strategy experiment</h2>
        <p>Compare three parameter profiles against the exact same synthetic price path. This tests research settings, not privileged fills or customer outcomes.</p>
      </div>
      <span className="admin-research-badge"><AlertTriangle size={13}/> EXPERIMENTAL · NOT FOR PRODUCTION</span>
    </div>
    <div className="admin-research-safety">
      <ShieldCheck size={18}/>
      <div><strong>Hard-isolated simulation</strong><span>No user accounts are changed. No broker API, order endpoint, wallet, deposit or real-money execution is called. All profiles use identical prices and outcome rules.</span></div>
    </div>
    <div className="admin-research-stats">
      <article className="panel"><small>TEST DATA</small><strong>{prices.length.toLocaleString()}</strong><span>Synthetic observations</span></article>
      <article className="panel"><small>PROFILES</small><strong>03</strong><span>Local owner test profiles</span></article>
      <article className="panel"><small>BEST SAMPLE RESULT</small><strong>{best?.rate === null || best?.rate === undefined ? '—' : best.rate.toFixed(1) + '%'}</strong><span>Historical direction match only</span></article>
    </div>
    <div className="panel admin-research-table">
      <div className="panel-heading"><div><div className="panel-kicker">CONTROLLED COMPARISON</div><h2>Same market path · different rule parameters</h2></div><button className="button button-primary" onClick={runExperiment}><Play size={14}/> Run experiment</button></div>
      <div className="admin-research-grid admin-research-head"><span>PROFILE</span><span>RULE</span><span>HORIZON</span><span>TRIGGERS</span><span>FOLLOW-THROUGH</span></div>
      {results.map(item => <div className="admin-research-grid" key={item.name}>
        <strong>{item.name}<small>{profiles.find(profile => profile.name === item.name)?.description}</small></strong>
        <span>EMA {item.fast}/{item.slow}</span><span>{item.horizon} candles</span><span>{item.triggers}</span><b>{item.rate === null ? '—' : item.rate.toFixed(1) + '%'}<small>{item.favorable}/{item.resolved} favourable</small></b>
      </div>)}
      <p className="billing-footnote">The generated path is synthetic and deterministic. These percentages are not live-market accuracy, profitability, a forecast or evidence that any strategy will work in future conditions. No fees, payout, spread, slippage or execution latency are modelled.</p>
    </div>
    <div className="admin-research-lower">
      <section className="panel"><div className="panel-heading"><div><div className="panel-kicker">GUARDRAILS</div><h2>Experiment boundaries</h2></div><ShieldCheck size={18}/></div>
        <div className="admin-check-row"><span>Admin-only navigation gate</span><b className="admin-good">EXISTING ROLE CHECK</b></div>
        <div className="admin-check-row"><span>Shared market data for all profiles</span><b className="admin-good">ENFORCED</b></div>
        <div className="admin-check-row"><span>Broker execution / live orders</span><b className="admin-warn">BLOCKED</b></div>
        <div className="admin-check-row"><span>Customer wallet / account writes</span><b className="admin-warn">NONE</b></div>
        <div className="admin-check-row"><span>Production risk policy bypass</span><b className="admin-warn">NOT PRESENT</b></div>
      </section>
      <section className="panel"><div className="panel-heading"><div><div className="panel-kicker">SESSION AUDIT</div><h2><ClipboardList size={17}/> Local experiment log</h2></div><Activity size={18}/></div>
        <div className="admin-research-events">{events.map((event, index) => <div key={index}>{event}</div>)}</div>
        <small className="billing-footnote">Session-only log for prototype review. It is not a tamper-proof production audit trail.</small>
      </section>
    </div>
  </section>
}
