import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type Account = { id: string; mode: 'demo' | 'real'; currency: string; balance: number }
type Trade = { id: string; mode: string; symbol: string; contract_type: string; stake: number; status: string; profit: number | null; note: string | null }
type Status = { accounts: Account[]; trades: Trade[]; tradingOn: boolean; liveOn: boolean; maxStake: number; maxDailyLoss: number }

async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!supabase) throw new Error('Supabase is not configured.')
  const { data, error } = await supabase.functions.invoke('deriv-trade', { body })
  if (error) {
    const detail = await (error as { context?: Response }).context?.json?.().catch(() => null)
    throw new Error(detail?.error || 'Request failed. Check your Deriv account before retrying.')
  }
  return data as T
}

export default function DerivTradingDesk() {
  const [status, setStatus] = useState<Status | null>(null)
  const [accountId, setAccountId] = useState('')
  const [symbol, setSymbol] = useState('1HZ100V')
  const [stake, setStake] = useState('1')
  const [duration, setDuration] = useState('5')
  const [unit, setUnit] = useState<'t' | 'm'>('t')
  const [quote, setQuote] = useState<{ payout: number; price: number; currency: string; contractType: 'CALL' | 'PUT'; requestId: string } | null>(null)
  const [confirm, setConfirm] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    const next = await call<Status>({ action: 'status' })
    setStatus(next)
    // Demo is always the default selection.
    setAccountId((current) => current || next.accounts.find((a) => a.mode === 'demo')?.id || '')
  }, [])
  useEffect(() => { refresh().catch((e: Error) => setMessage(e.message)) }, [refresh])

  const account = status?.accounts.find((a) => a.id === accountId)
  const live = account?.mode === 'real'
  const order = { accountId, symbol: symbol.trim(), stake: Number(stake), duration: Number(duration), durationUnit: unit }
  const changed = () => { setQuote(null); setConfirm('') }

  const run = async (task: () => Promise<void>) => {
    setBusy(true); setMessage('')
    try { await task() } catch (e) { setMessage((e as Error).message) } finally { setBusy(false) }
  }
  const getQuote = (contractType: 'CALL' | 'PUT') => run(async () => {
    changed()
    const next = await call<{ payout: number; price: number; currency: string }>({ action: 'quote', ...order, contractType })
    setQuote({ ...next, contractType, requestId: crypto.randomUUID() })
  })
  const buy = () => run(async () => {
    if (!quote) return
    const sent = quote
    changed() // one attempt per quote
    await call({ action: 'buy', ...order, contractType: sent.contractType, requestId: sent.requestId, minPayout: sent.payout * 0.98, confirm })
    setMessage('Trade placed.')
    await refresh()
  })

  return (
    <section className="panel payment-panel">
      <div className="panel-heading"><div><div className="panel-kicker">{live ? 'LIVE · REAL MONEY' : 'DEMO'}</div><h2>Deriv trading</h2></div></div>
      {status && <p className="billing-footnote">Trading {status.tradingOn ? 'on' : 'off'} · Live {status.liveOn ? 'on' : 'off'} · Max stake {status.maxStake} · Daily loss limit {status.maxDailyLoss}</p>}
      <p><select value={accountId} onChange={(e) => { setAccountId(e.target.value); changed() }}>
        <option value="">Choose account</option>
        {status?.accounts.map((a) => <option key={a.id} value={a.id}>{a.mode === 'real' ? 'LIVE' : 'Demo'} {a.id} · {a.balance} {a.currency}</option>)}
      </select></p>
      <p><label>Market <input value={symbol} onChange={(e) => { setSymbol(e.target.value); changed() }} /></label></p>
      <p><label>Stake <input inputMode="decimal" value={stake} onChange={(e) => { setStake(e.target.value); changed() }} /></label></p>
      <p><label>Duration <input inputMode="numeric" value={duration} onChange={(e) => { setDuration(e.target.value); changed() }} /></label>
        <select value={unit} onChange={(e) => { setUnit(e.target.value as 't' | 'm'); changed() }}><option value="t">ticks</option><option value="m">minutes</option></select></p>
      <p><button disabled={busy || !accountId} onClick={() => getQuote('CALL')}>Quote Rise</button> <button disabled={busy || !accountId} onClick={() => getQuote('PUT')}>Quote Fall</button></p>
      {quote && <>
        <p><strong>{quote.contractType === 'CALL' ? 'Rise' : 'Fall'}: pay {quote.price}, receive {quote.payout} {quote.currency} if you win. You can lose the whole stake.</strong></p>
        {live && <p><label>Type LIVE to confirm <input value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label></p>}
        <p><button disabled={busy || (live && confirm !== 'LIVE')} onClick={buy}>{live ? 'Buy with real money' : 'Buy on demo'}</button></p>
      </>}
      {message && <p role="status">{message}</p>}
      <p><button disabled={busy} onClick={() => run(refresh)}>Refresh</button></p>
      <ul>{status?.trades.map((t) => <li key={t.id}>{t.mode} · {t.symbol} · {t.contract_type === 'CALL' ? 'Rise' : 'Fall'} · {t.stake} · {t.status}{t.profit !== null ? ` · ${t.profit}` : ''}{t.note ? ` · ${t.note}` : ''}</li>)}</ul>
    </section>
  )
}
