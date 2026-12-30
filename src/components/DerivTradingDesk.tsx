import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import MarketTimeline from './MarketTimeline'

type Account = { id: string; mode: 'demo' | 'real'; currency: string; balance: number }
type Trade = { id: string; mode: string; symbol: string; contract_type: string; stake: number; status: string; profit: number | null; note: string | null }
type Status = { connected?: boolean; accounts: Account[]; trades: Trade[]; tradingOn: boolean; liveOn: boolean; maxStake: number; maxDailyLoss: number; accountsLastCheckedAt?: string; problem?: string }
type Order = { accountId: string; symbol: string; stake: number; duration: number; durationUnit: 't' | 'm' }
// A quote carries the exact order it priced, so "Buy" can never send something different.
type Quote = { order: Order; marketName: string; live: boolean; contractType: 'CALL' | 'PUT'; payout: number; price: number; currency: string; requestId: string }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('This service is temporarily unavailable. Please try again later.')
  const { data, error } = await supabase.functions.invoke('deriv-trade', { body })
  if (error) throw new Error('Deriv is temporarily unavailable. Check your connection and try again.')
  return data as T
}

export default function DerivTradingDesk({ onConnect }: { onConnect: () => void }) {
  const [status, setStatus] = useState<Status | null>(null)
  const [accountId, setAccountId] = useState('')
  const [market, setMarket] = useState({ symbol: '1HZ100V', name: 'Volatility 100 (1s) Index' })
  const [stake, setStake] = useState('1')
  const [duration, setDuration] = useState('5')
  const [unit, setUnit] = useState<'t' | 'm'>('t')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(true)
  const later = useRef<number | undefined>(undefined)

  const refresh = useCallback(async () => {
    const next = await call<Status>({ action: 'status' })
    setStatus({ ...next, accountsLastCheckedAt: new Date().toISOString() })
    // Demo is always the default selection.
    setAccountId((current) => current || next.accounts.find((a) => a.mode === 'demo')?.id || '')
  }, [])
  useEffect(() => {
    let active = true
    const sync = () => {
      refresh().catch((e: Error) => { if (active) setMessage(e.message) })
        .finally(() => { if (active) setBusy(false) })
    }
    sync()
    // Pull balances directly from Deriv every 30 seconds; no Ricom-side balance ledger.
    const interval = window.setInterval(sync, 30000)
    return () => {
      active = false
      window.clearInterval(interval)
      window.clearTimeout(later.current)
    }
  }, [refresh])

  const changed = useCallback(() => { setQuote(null); setConfirm('') }, [])
  const pickMarket = useCallback((next: { symbol: string; name: string }) => { setMarket(next); changed() }, [changed])

  const account = status?.accounts.find((a) => a.id === accountId)
  const live = account?.mode === 'real'
  const blocked = !status ? ''
    : !status.tradingOn ? 'Trading is temporarily unavailable. Please try again later.'
    : live && !status.liveOn ? 'Live trading is currently unavailable. Please try again later.'
    : ''
  const connected = Boolean(status && !status.problem && status.accounts.length)
  const badge = !connected ? (busy && !status ? 'CONNECTING' : 'NOT CONNECTED') : blocked ? 'OFF' : live ? 'LIVE · REAL MONEY' : 'DEMO'
  const ready = Boolean(account) && !blocked && !busy

  const run = async (task: () => Promise<void>) => {
    setBusy(true); setMessage('')
    try { await task() } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
  }
  const getQuote = (contractType: 'CALL' | 'PUT') => run(async () => {
    changed()
    const order: Order = { accountId, symbol: market.symbol, stake: Number(stake), duration: Number(duration), durationUnit: unit }
    const next = await call<{ payout: number; price: number; currency: string }>({ action: 'quote', ...order, contractType })
    setQuote({ ...next, order, marketName: market.name, live, contractType, requestId: crypto.randomUUID() })
  })
  const buy = () => run(async () => {
    if (!quote) return
    const sent = quote
    const typed = confirm
    changed() // one attempt per quote
    await call({ action: 'buy', ...sent.order, contractType: sent.contractType, requestId: sent.requestId, minPayout: sent.payout * 0.98, confirm: typed })
    setMessage('Trade placed. Account balance and settlement status will sync shortly.')
    window.clearTimeout(later.current)
    // Release the Buy loading state as soon as Deriv confirms the contract.
    // A balance refresh is useful, but should not add another Deriv round trip
    // to the critical path of a successful purchase.
    later.current = window.setTimeout(() => { refresh().catch(() => {}) }, 5000)
    }
  })

  return (
    <>
      <section className="panel payment-panel deriv-balance-panel">
        <div className="panel-heading">
          <div><div className="panel-kicker">LIVE ACCOUNT SYNC</div><h2>Deriv balances</h2></div>
          <span className={connected ? 'billing-status active' : 'billing-status'}>{busy ? 'SYNCING' : connected ? 'SYNCED' : 'NOT CONNECTED'}</span>
        </div>
        <p className="billing-footnote">Balances are read directly from Deriv. Demo and real accounts remain separate. Ricom does not hold or transfer these funds.</p>
        <div className="deriv-balance-grid">
          {(['demo', 'real'] as const).map((mode) => {
            const matches = status?.accounts.filter((item) => item.mode === mode) ?? []
            return <div className="deriv-balance-card" key={mode}>
              <div className="deriv-balance-card-heading">
                <span>{mode === 'demo' ? 'DERIV DEMO' : 'DERIV REAL'}</span>
                <span className={mode === 'real' ? 'deriv-account-type real' : 'deriv-account-type demo'}>{mode === 'real' ? 'REAL MONEY' : 'VIRTUAL'}</span>
              </div>
              {matches.length ? matches.map((item) => <div className="deriv-balance-entry" key={item.id}>
                <strong>{Number.isFinite(item.balance) ? item.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'} <small>{item.currency}</small></strong>
                <span>{item.id}</span>
              </div>) : <div className="deriv-balance-empty">{status?.problem || (status ? 'No account returned by Deriv' : 'Waiting for Deriv…')}</div>}
            </div>
          })}
        </div>
        <div className="settings-row"><span>Last sync</span><strong>{status?.accountsLastCheckedAt ? new Date(status.accountsLastCheckedAt).toLocaleTimeString() : 'Refreshing from Deriv'}</strong></div>
        {!connected && <div className="deriv-connect-notice">
          <strong>Deriv is not connected to this Ricom account.</strong>
          <span>Connect and authorize your own Deriv account first. Balance sync will work after approval.</span>
          <button className="button button-primary" onClick={onConnect}>Connect Deriv</button>
        </div>}
        <div className="builder-actions">
          <button className="button button-secondary" disabled={busy || !connected} onClick={() => run(refresh)}> <span>↻</span> Sync balances now</button>
        </div>
      </section>
      <MarketTimeline onMarketChange={pickMarket} />
      <section className="panel payment-panel">
        <div className="panel-heading">
          <div><div className="panel-kicker">YOUR DERIV ACCOUNT</div><h2>Trade Rise / Fall</h2></div>
          <span className={connected && !blocked ? 'billing-status active' : 'billing-status'}>{badge}</span>
        </div>
        {status?.problem && <p className="market-error">{status.problem} Reconnect your own Deriv account and approve trade access.</p>}
        <div className="field-group"><label>ACCOUNT</label>
          <select className="rule-select" value={accountId} disabled={busy} onChange={(e) => { setAccountId(e.target.value); changed() }}>
            <option value="">Choose account</option>
            {status?.accounts.map((a) => <option key={a.id} value={a.id}>{a.mode === 'real' ? 'LIVE' : 'Demo'} · {a.balance} {a.currency} · {a.id}</option>)}
          </select>
        </div>
        <div className="broker-order-fields">
          <div className="field-group"><label>TRADE AMOUNT{account ? ` · ${account.currency}` : ''}</label>
            <div className="number-field"><input aria-label="Trade amount" type="number" inputMode="decimal" min="0.35" max={status?.maxStake} step="0.01" value={stake} disabled={busy} onChange={(e) => { setStake(e.target.value); changed() }} /></div>
            <div className="broker-quick-values">{['1','2','5','10'].map(value=><button type="button" key={value} className={stake===value?'active':''} disabled={busy} onClick={()=>{setStake(value);changed()}}>{value} {account?.currency||''}</button>)}</div>
          </div>
          <div className="field-group"><label>CONTRACT DURATION</label>
            <div className="number-field"><input aria-label="Contract duration" inputMode="numeric" type="number" min="1" max="1000" value={duration} disabled={busy} onChange={(e) => { setDuration(e.target.value); changed() }} /></div>
            <div className="broker-quick-values">{(unit==='t'?['1','5','10','20']:['1','5','15','30']).map(value=><button type="button" key={value} className={duration===value?'active':''} disabled={busy} onClick={()=>{setDuration(value);changed()}}>{value} {unit==='t'?'ticks':'min'}</button>)}</div>
          </div>
        </div>
        <div className="mode-switch broker-duration-units">
          <button type="button" className={unit === 't' ? 'active' : ''} disabled={busy} onClick={() => { setUnit('t'); setDuration('5'); changed() }}>Ticks</button>
          <button type="button" className={unit === 'm' ? 'active' : ''} disabled={busy} onClick={() => { setUnit('m'); setDuration('1'); changed() }}>Minutes</button>
        </div>
        <small className="field-hint">Market: {market.name}. Select instruments in Market Watch above.</small>
        {blocked && <p className="market-error">{blocked}</p>}
        <div className="broker-direction-actions">
          <button type="button" className="broker-direction-buy" disabled={!ready || !Number.isFinite(Number(stake)) || Number(stake)<=0 || Number(stake)>(status?.maxStake ?? Infinity) || !Number.isInteger(Number(duration)) || Number(duration)<1 || Number(duration)>1000} onClick={() => getQuote('CALL')}>
            <strong>BUY · RISE <span>↑</span></strong><small>Profit if the market finishes higher</small>
          </button>
          <button type="button" className="broker-direction-sell" disabled={!ready || !(Number(stake)>0) || !(Number(duration)>0)} onClick={() => getQuote('PUT')}>
            <strong>BUY · FALL <span>↓</span></strong><small>Profit if the market finishes lower</small>
          </button>
        </div>
        <p className="broker-order-note">Deriv Rise/Fall contracts are purchased in either direction. The red button buys a Fall contract; it does not open a CFD short position.</p>
        {quote && <>
          <div className="broker-quote-ticket">
            <div className="broker-quote-ticket-head"><span>DERIV QUOTE · {quote.live ? 'LIVE ACCOUNT' : 'DEMO ACCOUNT'}</span><strong>{quote.contractType === 'CALL' ? 'RISE ↑' : 'FALL ↓'}</strong></div>
            <div className="broker-quote-market">{quote.marketName}<small>{quote.order.symbol} · {quote.order.duration} {quote.order.durationUnit === 't' ? 'ticks' : 'minutes'}</small></div>
            <div className="broker-quote-values"><div><small>STAKE / PURCHASE PRICE</small><strong>{quote.price.toFixed(2)} {quote.currency}</strong></div><div><small>POTENTIAL PAYOUT</small><strong>{quote.payout.toFixed(2)} {quote.currency}</strong></div></div>
            <p>Potential net return: {(quote.payout-quote.price).toFixed(2)} {quote.currency}. The full purchase price may be lost.</p>
          </div>
          {quote.live && <div className="field-group"><label>TYPE LIVE TO CONFIRM</label><div className="number-field"><input value={confirm} autoCapitalize="characters" onChange={(e) => setConfirm(e.target.value.toUpperCase())} /></div></div>}
          <div className="builder-actions">
            <button className="button button-primary" disabled={busy || (quote.live && confirm !== 'LIVE')} onClick={buy}>{quote.live ? 'Buy with real money' : 'Buy on demo'}</button>
          </div>
        </>}
        {(busy || message) && <div className="run-message" role="status"><span className="message-dot"/>{busy ? 'Talking to Deriv…' : message}</div>}
        <div className="builder-actions"><button className="button button-secondary" disabled={busy} onClick={() => run(refresh)}>Refresh</button></div>
        {status && <small className="field-hint">Maximum stake {status.maxStake} · Daily loss limit {status.maxDailyLoss}</small>}
      </section>
      <section className="panel payment-panel">
        <div className="panel-heading"><div><div className="panel-kicker">CONTRACT PERFORMANCE</div><h2>Execution summary</h2></div><span className="billing-status">LAST 20 CONTRACTS</span></div>
        <div className="report-metrics">
          <div><small>CONTRACTS RUN</small><strong>{status?.trades.filter(t => ['open', 'settled', 'pending', 'unknown'].includes(t.status)).length ?? 0}</strong><span>Confirmed or unresolved buys</span></div>
          <div><small>CONTRACTS WON</small><strong className="positive-text">{status?.trades.filter(t => t.status === 'settled' && (t.profit ?? 0) > 0).length ?? 0}</strong><span>Settled with net profit</span></div>
          <div><small>CONTRACTS LOST</small><strong className="negative-text">{status?.trades.filter(t => t.status === 'settled' && (t.profit ?? 0) <= 0).length ?? 0}</strong><span>Settled at break-even or loss</span></div>
          <div><small>PENDING / UNKNOWN</small><strong>{status?.trades.filter(t => ['open', 'pending', 'unknown'].includes(t.status)).length ?? 0}</strong><span>Not yet counted as won or lost</span></div>
        </div>
        <p className="billing-footnote">Counts cover the latest 20 recorded contracts returned by Ricom. Only Deriv-confirmed purchases count as runs; only settled contracts count as wins or losses. This is not a lifetime account statement.</p>
      </section>
      <section className="panel payment-panel">
        <div className="panel-heading"><div><div className="panel-kicker">HISTORY</div><h2>Your trades</h2></div></div>
        {status?.trades.length ? status.trades.map((t) => <div className="settings-row" key={t.id}>
          <span>{t.mode === 'real' ? 'LIVE' : 'Demo'} · {t.symbol} · {t.contract_type === 'CALL' ? 'Rise' : 'Fall'} · {t.stake}</span>
          <strong>{t.status === 'settled' ? `${(t.profit ?? 0) >= 0 ? '+' : ''}${t.profit}` : t.note || t.status}</strong>
        </div>) : <p className="billing-footnote">No trades yet.</p>}
      </section>
    </>
  )
}
