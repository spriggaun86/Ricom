import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, RotateCcw, WalletCards, X } from 'lucide-react'
import { PAPER_START, closePaperPosition, openPaperPosition, paperPositionPnl, sanitizePaperWallet, type OpenRejection, type PaperPosition as Position, type PaperSide as Side, type PaperWallet as Wallet } from '../lib/paperWallet'
const KEY='ricom-paper-wallet-v1', START=PAPER_START
const usd=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n)
export default function PaperTradingDesk({price,symbol,marketName,entriesBlocked=false}:{price:number|null;symbol:string;marketName:string;entriesBlocked?:boolean}) {
 const [wallet,setWallet]=useState<Wallet>(()=>{try{const raw=localStorage.getItem(KEY);return raw?sanitizePaperWallet(JSON.parse(raw)):{cash:START,positions:[],history:[],realized:0}}catch{return {cash:START,positions:[],history:[],realized:0}}})
 const [amount,setAmount]=useState('5')
 const [stopLossPct,setStopLossPct]=useState('2')
 const [takeProfitPct,setTakeProfitPct]=useState('4')
 const autoClosed=useRef(new Set<string>())
 const [message,setMessage]=useState('Your $10,000 virtual wallet is ready.')
 const mark=price!==null&&Number.isFinite(price)&&price>0&&price<=1e12?price:null
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(wallet))}catch{setMessage('Could not save wallet in this browser.')}} ,[wallet])
 // Keep tabs consistent: adopt wallet changes made in another tab of this browser.
 useEffect(()=>{
  const onStorage=(e:StorageEvent)=>{
   if(e.key!==null&&e.key!==KEY)return
   try{setWallet(e.newValue?sanitizePaperWallet(JSON.parse(e.newValue)):{cash:START,positions:[],history:[],realized:0});setMessage('Wallet updated from another tab.')}catch{/* ignore unreadable data */}
  }
  window.addEventListener('storage',onStorage)
  return()=>window.removeEventListener('storage',onStorage)
 },[])
 const unrealized=useMemo(()=>wallet.positions.reduce((sum,p)=>{const current=p.symbol===symbol?(mark??p.entry):p.entry;return sum+paperPositionPnl(p,current)},0),[wallet.positions,mark,symbol])
 const invested=wallet.positions.reduce((sum,p)=>sum+p.amount,0), equity=wallet.cash+invested+unrealized, parsed=Number(amount)
 const canOpen=!entriesBlocked&&!!mark&&parsed>0&&parsed<=10&&parsed<=wallet.cash&&wallet.positions.length<1&&wallet.realized+unrealized>-25
const openReasons:Record<OpenRejection,string>={
  position_limit:'Demo risk limit reached: only one open paper position is allowed.',
  loss_limit:'Demo session loss limit reached ($25). Stop and review before continuing.',
  stake_limit:'Demo risk limit: maximum $10 per paper position.',
  invalid_amount:'Enter an amount above $0 and within available cash.',
  insufficient_cash:'Enter an amount above $0 and within available cash.',
  invalid_position:'This order could not be validated. Check the market, amount, stop loss and take profit.',
  duplicate_id:'Duplicate order rejected.',
 }
 const open=(side:Side)=>{
  try{const raw=localStorage.getItem(KEY);if(raw){const stored=sanitizePaperWallet(JSON.parse(raw));if(stored.positions.length>=1&&wallet.positions.length<1){setWallet(stored);setMessage('A position was opened in another tab. Review the wallet before placing another order.');return}}}catch{/* fall through to the checks below */}
  if(entriesBlocked){setMessage('Safe-disconnect protection is paused. Resume monitoring before opening another paper position.');return}
  if(!mark){setMessage('Waiting for a fresh Deriv live price (the feed is disconnected or stale).');return}
  if(!/^[A-Za-z0-9._-]{1,32}$/.test(symbol)){setMessage('Choose a valid market before placing a paper order.');return}
  const sl=Number(stopLossPct),tp=Number(takeProfitPct)
  if(!Number.isFinite(sl)||sl<=0||sl>50||!Number.isFinite(tp)||tp<=0||tp>100){setMessage('Stop loss must be 0.1–50% and take profit 0.1–100%.');return}
  const p:Position={id:crypto.randomUUID(),side,symbol,marketName,amount:parsed,units:parsed/mark,entry:mark,stopLoss:mark*(side==='long'?1-sl/100:1+sl/100),takeProfit:mark*(side==='long'?1+tp/100:1-tp/100),openedAt:new Date().toISOString()}
  // Check once for a precise message, then enforce again inside the state update so the limits hold against the latest wallet.
  const result=openPaperPosition(wallet,p,unrealized)
  if(!result.ok){setMessage(openReasons[result.reason]);return}
  setWallet(w=>{const next=openPaperPosition(w,p,unrealized);return next.ok?next.wallet:w})
  setMessage(`Paper ${side} opened at ${mark.toFixed(4)}. No broker order was sent.`)
 }
 // A position is only ever closed at a live quote for its own market. Falling back to the entry price (feed stale,
 // disconnected, or a different market selected) would book zero P/L and hide a loss.
 const close=useCallback((p:Position,exitPrice?:number)=>{
  const exit=exitPrice??(p.symbol===symbol?mark:null)
  if(exit===null||!Number.isFinite(exit)||exit<=0){setMessage(`Cannot close at a live price right now. Select ${p.marketName} and wait for a fresh quote.`);return}
  setWallet(w=>closePaperPosition(w,p.id,exit,new Date().toISOString()))
  setMessage('Position close requested. Wallet accounting is updated once per position.')
 },[mark,symbol])
 useEffect(()=>{if(!mark)return;for(const position of wallet.positions){if(position.symbol!==symbol||autoClosed.current.has(position.id))continue;const stopHit=position.side==='long'?mark<=position.stopLoss:mark>=position.stopLoss;const targetHit=position.side==='long'?mark>=position.takeProfit:mark<=position.takeProfit;if(stopHit||targetHit){autoClosed.current.add(position.id);close(position,mark);setMessage(`Automatic ${stopHit?'stop-loss':'take-profit'} exit triggered for ${position.symbol}.`)}}},[mark,wallet.positions,symbol,close])
 const reset=()=>{if(!window.confirm('Reset the wallet to $10,000 and clear all paper trades?'))return;autoClosed.current.clear();setWallet({cash:START,positions:[],history:[],realized:0});setMessage('Demo wallet reset to $10,000.')}
 return <section className="paper-desk panel">
  <div className="panel-heading"><div><div className="panel-kicker">SIMULATED EXECUTION ENGINE</div><h2>Paper trading desk</h2></div><span className="paper-mode-pill">DEMO · USD</span></div>
  <div className="paper-wallet-grid">
   <div className="paper-wallet-card featured"><span>ACCOUNT EQUITY</span><strong>{usd(equity)}</strong><small>Starting balance {usd(START)}</small></div>
   <div className="paper-wallet-card"><span>AVAILABLE CASH</span><strong>{usd(wallet.cash)}</strong><small>Unallocated funds</small></div>
   <div className="paper-wallet-card"><span>OPEN P/L</span><strong className={unrealized>=0?'positive-text':'negative-text'}>{unrealized>=0?'+':''}{usd(unrealized)}</strong><small>{wallet.positions.length} open positions</small></div>
   <div className="paper-wallet-card"><span>REALIZED P/L</span><strong className={wallet.realized>=0?'positive-text':'negative-text'}>{wallet.realized>=0?'+':''}{usd(wallet.realized)}</strong><small>Closed positions</small></div>
  </div>
  <div className="paper-trade-layout">
   <div className="paper-order-panel"><div className="paper-subheading"><WalletCards size={16}/><strong>New paper order</strong></div>
    <div className="paper-live-price"><span>SELECTED MARKET · LIVE PRICE</span><strong>{mark?mark.toFixed(4):'Waiting for feed...'}</strong><small>{marketName} · {symbol} · Deriv public market stream</small></div>
    <label className="paper-label" htmlFor="paper-amount">ORDER AMOUNT (USD)</label><input id="paper-amount" className="paper-amount-input" type="number" min="1" max={Math.min(10,wallet.cash)} step="1" value={amount} onChange={e=>setAmount(e.target.value)}/>
    <div className="paper-risk-inputs"><label>STOP LOSS %<input type="number" min="0.1" max="50" step="0.1" value={stopLossPct} onChange={e=>setStopLossPct(e.target.value)}/></label><label>TAKE PROFIT %<input type="number" min="0.1" max="100" step="0.1" value={takeProfitPct} onChange={e=>setTakeProfitPct(e.target.value)}/></label></div><div className="paper-quick-amounts">{[1,2,5,10].map(n=><button type="button" key={n} onClick={()=>setAmount(String(n))}>$ {n}</button>)}</div>
    <div className="paper-execution-buttons"><button type="button" className="paper-buy-button" disabled={!canOpen} onClick={()=>open('long')}><ArrowUpRight size={16}/> BUY / LONG</button><button type="button" className="paper-sell-button" disabled={!canOpen} onClick={()=>open('short')}><ArrowDownRight size={16}/> SELL / SHORT</button></div>
    {entriesBlocked&&<p className="safe-entry-blocked">New paper entries are blocked until Safe-Disconnect monitoring is active again.</p>}<p className="paper-risk-note">Demo risk guard: max $10 per position, one open position and a $25 realized-plus-open loss stop. Paper spot-style simulation has no leverage, fees, spread or slippage. Short-side losses are capped at the reserved stake. Stop-loss and take-profit trigger from incoming live ticks; gaps may cause exit beyond the displayed level.</p><div className="paper-message">{message}</div><button type="button" className="paper-reset-button" onClick={reset}><RotateCcw size={13}/> Reset demo wallet</button>
   </div>
   <div className="paper-positions-panel"><div className="paper-subheading"><strong>Open positions</strong><span>{wallet.positions.length} ACTIVE</span></div>
    {wallet.positions.length?<div className="paper-position-list">{wallet.positions.map(p=>{const live=p.symbol===symbol?mark:null,pnl=live===null?null:paperPositionPnl(p,live);return <div className="paper-position-row" key={p.id}><div className="paper-position-top"><span className={p.side==='long'?'paper-side-long':'paper-side-short'}>{p.side.toUpperCase()} · {p.marketName}</span><small>{new Date(p.openedAt).toLocaleTimeString()}</small></div><div className="paper-position-values"><div><small>ENTRY</small><strong>{p.entry.toFixed(4)}</strong></div><div><small>MARK</small><strong>{live===null?'—':live.toFixed(4)}</strong></div><div><small>AMOUNT</small><strong>{usd(p.amount)}</strong></div><div><small>OPEN P/L</small><strong className={pnl===null?'':pnl>=0?'positive-text':'negative-text'}>{pnl===null?'—':`${pnl>=0?'+':''}${usd(pnl)}`}</strong></div><div><small>STOP / TARGET</small><strong>{p.stopLoss.toFixed(4)} / {p.takeProfit.toFixed(4)}</strong></div></div><button type="button" className="paper-close-button" disabled={live===null} title={live===null?'Needs a fresh live price for this market':undefined} onClick={()=>close(p)}><X size={13}/> Close position</button></div>})}</div>:<div className="paper-empty">No open positions. Place a paper order to see it here.</div>}
    <div className="paper-subheading paper-history-heading"><strong>Recent closed positions</strong><span>{wallet.history.length} CLOSED</span></div>
    {wallet.history.length?<div className="paper-history-list">{wallet.history.slice(0,6).map(t=><div className="paper-history-row" key={t.id}><span className={t.side==='long'?'paper-side-long':'paper-side-short'}>{t.side.toUpperCase()} · {t.marketName}</span><small>{new Date(t.closedAt).toLocaleString()}</small><strong className={t.pnl>=0?'positive-text':'negative-text'}>{t.pnl>=0?'+':''}{usd(t.pnl)}</strong></div>)}</div>:<div className="paper-empty compact">Closed trades will appear here.</div>}
   </div>
  </div><p className="paper-disclaimer">DEMO ONLY · $10,000 is virtual and saved in this browser. This desk does not send orders to Deriv.</p>
 </section>
}