import { useMemo, useState } from 'react'
import { Activity, BarChart3, Info, Radio, Target } from 'lucide-react'
import { analyzeLastDigits } from '../lib/lastDigitAnalyzer'
import './LastDigitAnalyzer.css'
type Props = { ticks: number[]; decimals: number; marketName: string; marketSymbol: string; feedFresh: boolean }
const WINDOWS = [50, 120, 250, 500] as const
export default function LastDigitAnalyzer({ ticks, decimals, marketName, marketSymbol, feedFresh }: Props) {
  const [windowSize, setWindowSize] = useState<number>(120)
  const [focusDigit, setFocusDigit] = useState(6)
  const analysis = useMemo(() => analyzeLastDigits(ticks, decimals, windowSize), [ticks, decimals, windowSize])
  const focused = analysis.digits[focusDigit]
  const enoughData = analysis.sampleSize >= 100
  const maxCount = Math.max(1, ...analysis.digits.map(item => item.count))
  return (
    <section className="panel digit-analyzer-panel">
      <div className="panel-heading digit-heading">
        <div><div className="panel-kicker">SPRIGGO · DIGIT INTELLIGENCE</div><h2>Last digit analyzer</h2><p className="digit-subtitle">{marketName} · {marketSymbol}</p></div>
        <span className={feedFresh ? 'digit-feed-status live' : 'digit-feed-status'}><Radio size={13}/>{feedFresh ? 'LIVE TICKS' : 'WAITING FOR FEED'}</span>
      </div>
      <div className="digit-toolbar">
        <label htmlFor="digit-window">OBSERVATION WINDOW</label>
        <select id="digit-window" value={windowSize} onChange={event => setWindowSize(Number(event.target.value))}>
          {WINDOWS.map(size => <option value={size} key={size}>Last {size} ticks</option>)}
        </select>
        <span>{analysis.sampleSize} / {windowSize} observations</span>
      </div>
      <div className="digit-overview-grid">
        <article className="digit-summary-card"><span><Activity size={14}/> MOST OBSERVED</span><strong>{analysis.mostObserved ?? '—'}</strong><small>{analysis.mostObserved === null ? 'Waiting for observations' : analysis.digits[analysis.mostObserved].count + ' appearances in this sample'}</small></article>
        <article className="digit-summary-card"><span><BarChart3 size={14}/> LEAST OBSERVED</span><strong>{analysis.leastObserved ?? '—'}</strong><small>{analysis.leastObserved === null ? 'Waiting for observations' : analysis.digits[analysis.leastObserved].count + ' appearances in this sample'}</small></article>
        <article className="digit-summary-card"><span><Target size={14}/> LATEST DIGIT</span><strong>{analysis.latestDigit ?? '—'}</strong><small>Last displayed quote digit</small></article>
      </div>
      <div className="digit-distribution">
        <div className="digit-section-heading"><div><strong>Observed digit distribution</strong><small>Each digit has a 10% reference share under a uniform model.</small></div><span>SELECT A DIGIT</span></div>
        <div className="digit-bars">
          {analysis.digits.map(item => (
            <button type="button" key={item.digit} className={focusDigit === item.digit ? 'digit-bar-row selected' : 'digit-bar-row'} onClick={() => setFocusDigit(item.digit)} aria-pressed={focusDigit === item.digit}>
              <strong className="digit-number">{item.digit}</strong><span className="digit-bar-track"><i style={{ width: (item.count / maxCount * 100) + '%' }}/></span><span className="digit-count">{item.count}</span><span className="digit-percent">{item.percentage.toFixed(1)}%</span>
            </button>
          ))}
        </div>
      </div>
      <div className="digit-focus-card">
        <div className="digit-focus-main"><span>SELECTED DIGIT</span><strong>{focusDigit}</strong></div>
        <div className="digit-focus-stats">
          <div><small>OBSERVED</small><b>{focused.count} times</b></div>
          <div><small>SHARE</small><b>{focused.percentage.toFixed(2)}%</b></div>
          <div><small>VS 10% REFERENCE</small><b className={focused.deviationFromBaseline >= 0 ? 'digit-positive' : 'digit-negative'}>{focused.deviationFromBaseline >= 0 ? '+' : ''}{focused.deviationFromBaseline.toFixed(2)} pp</b></div>
          <div><small>CURRENT STREAK</small><b>{focused.trailingStreak} tick(s)</b></div>
        </div>
      </div>
      <div className={enoughData ? 'digit-evidence-note' : 'digit-evidence-note collecting'}>
        <Info size={16}/><p>{enoughData
          ? 'Descriptive evidence only: recent frequency is not a forecast or a higher probability of appearing next. Past frequencies do not establish an edge.'
          : 'Collecting observations. At least 100 valid ticks are needed for a descriptive review. Current sample: ' + analysis.sampleSize + '.'}</p>
      </div>
      <div className="digit-footer"><span>{feedFresh ? 'Connected to the public Deriv tick stream' : 'Waiting for a fresh Deriv tick stream'}</span><span>Research only · No orders are placed</span></div>
    </section>
  )
}
