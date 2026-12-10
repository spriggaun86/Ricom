import { buildCandles, type Candle } from '../lib/candleEngine'

export default function CandleChart({ prices }: { prices: number[] }) {
  const candles = buildCandles(prices, 3).slice(-36)
  const validCandles = candles.filter((c): c is Candle => c !== null)
  if (!validCandles.length) return <section className="panel candle-chart-panel"><div className="panel-kicker">OHLC VIEW</div><h2>Candle structure</h2><div className="candle-empty">Waiting for enough price observations to form candles.</div></section>
  const high = Math.max(...validCandles.map(c => c.high))
  const low = Math.min(...validCandles.map(c => c.low))
  const range = Math.max(high - low, Math.abs(high) * 0.00001, 0.000001)
  const y = (value: number) => 12 + (high - value) / range * 132
  const step = 1000 / candles.length
  return <section className="panel candle-chart-panel">
    <div className="panel-heading"><div><div className="panel-kicker">OHLC STRUCTURE · 3 OBSERVATIONS PER CANDLE</div><h2>Candle view</h2></div><span className="candle-count">{validCandles.length} candles · {candles.length-validCandles.length} gaps</span></div>
    <div className="candle-svg-wrap">
      <svg viewBox="0 0 1000 170" role="img" aria-label="Aggregated OHLC candlestick chart">
        {[0,1,2,3].map(n => <line key={n} x1="0" x2="1000" y1={12+n*44} y2={12+n*44} stroke="#3a2b20" strokeDasharray="4 7"/>)}
        {candles.map((c,i) => {
          if (!c) return <g key={i} className="candle-gap" />
          const rising=c.close>=c.open
          const x=step*i+step/2
          const top=Math.min(y(c.open),y(c.close))
          const height=Math.max(2,Math.abs(y(c.open)-y(c.close)))
          return <g key={i} className={rising?'candle-up':'candle-down'}>
            <line x1={x} x2={x} y1={y(c.high)} y2={y(c.low)} stroke="currentColor" strokeWidth="2"/>
            <rect x={x-step*.24} y={top} width={Math.max(5,step*.48)} height={height} rx="2" fill="currentColor"/>
          </g>
        })}
      </svg>
    </div>
    <div className="candle-legend"><span><i className="candle-up-dot"/> Bullish candle</span><span><i className="candle-down-dot"/> Bearish candle</span><span>High {high.toFixed(4)} · Low {low.toFixed(4)}</span></div>
  </section>
}
