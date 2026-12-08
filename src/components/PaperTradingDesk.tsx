import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownRight, ArrowUpRight, RotateCcw, WalletCards, X } from 'lucide-react'
type Side = 'long' | 'short'
type Position = { id:string; side:Side; symbol:string; marketName:string; amount:number; units:number; entry:number; stopLoss:number; takeProfit:number; openedAt:string }
type ClosedTrade = Position & { exit:number; pnl:number; closedAt:string }
type Wallet = { cash:number; positions:Position[]; history:ClosedTrade[]; realized:number }
const KEY='ricom-paper-wallet-v1', START=10000
const usd=(n:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n)
export default function PaperTradingDesk({price,symbol,marketName}:{price:number|null;symbol:string;marketName:string}) {
 const [wallet,setWallet]=useState<Wallet>(()=>{try{const raw=localStorage.getItem(KEY);if(raw){const v=JSON.parse(raw);if(Number.isFinite(v.cash)&&Array.isArray(v.positions)&&Array.isArray(v.history))return v}}catch{}return {cash:START,positions:[],history:[],realized:0}})
 const [amount,setAmount]=useState('100')
 const [stopLossPct,setStopLossPct]=useState('2')
 const [takeProfitPct,setTakeProfitPct]=useState('4')
 const autoClosed=useRef(new Set<string>())
 const [message,setMessage]=useState('Your $10,000 virtual wallet is ready.')
 const mark=price!==null&&Number.isFinite(price)&&price>0?price:null
 useEffect(()=>{try{localStorage.setItem(KEY,JSON.stringify(wallet))}catch{setMessage('Could not save wallet in this browser.')}} ,[wallet])
 const unrealized=useMemo(()=>wallet.positions.reduce((sum,p)=>sum+(p.side==='long'?(mark??p.entry)-p.entry:p.entry-(mark??p.entry))*p.units,0),[wallet.positions,mark])
 const invested=wallet.positions.reduce((sum,p)=>sum+p.amount,0), equity=wallet.cash+invested+unrealized, parsed=Number(amount)
 const open=(side:Side)=>{if(!mark){setMessage('Waiting for the Deriv live price feed.');return}if(!Number.isFinite(parsed)||parsed<=0||parsed>wallet.cash){setMessage('Enter an amount above $0 and within available cash.');return}const sl=Math.max(0,Number(stopLossPct)),tp=Math.max(0,Number(takeProfitPct));if(!Number.isFinite(sl)||!Number.isFinite(tp)){setMessage('Enter valid stop-loss and take-profit percentages.');return}const p:Position={id:crypto.randomUUID(),side,symbol,marketName,amount:parsed,units:parsed/mark,entry:mark,stopLoss:mark*(side==='long'?1-sl/100:1+sl/100),takeProfit:mark*(side==='long'?1+tp/100:1-tp/100),openedAt:new Date().toISOString()};setWallet(w=>({...w,cash:w.cash-parsed,positions:[p,...w.positions]}));setMessage(`Paper ${side} opened at ${mark.toFixed(4)}. No broker order was sent.`)}
 const close=(p:Position,exitPrice?:number)=>{const exit=exitPrice??mark??p.entry,pnl=(p.side==='long'?exit-p.entry:p.entry-exit)*p.units,closed={...p,exit,pnl,closedAt:new Date().toISOString()};setWallet(w=>({...w,cash:w.cash+p.amount+pnl,positions:w.positions.filter(x=>x.id!==p.id),history:[closed,...w.history].slice(0,100),realized:w.realized+pnl}));setMessage(`Position closed. Realized P/L: ${usd(pnl)}.`)}
 useEffect(()=>{if(!mark)return;for(const position of wallet.positions){if(autoClosed.current.has(position.id))continue;const stopHit=position.side==='long'?mark<=position.stopLoss:mark>=position.stopLoss;const targetHit=position.side==='long'?mark>=position.takeProfit:mark<=position.takeProfit;if(stopHit||targetHit){autoClosed.current.add(position.id);close(position,mark);setMessage(`Automatic ${stopHit?'stop-loss':'take-profit'} exit triggered for ${position.symbol}.`)}}},[mark,wallet.positions])
 const reset=()=>{if(!window.confirm('Reset the wallet to $10,000 and clear all paper trades?'))return;setWallet({cash:START,positions:[],history:[],realized:0});setMessage('Demo wallet reset to $10,000.')}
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
    <label className="paper-label" htmlFor="paper-amount">ORDER AMOUNT (USD)</label><input id="paper-amount" className="paper-amount-input" type="number" min="1" max={wallet.cash} step="1" value={amount} onChange={e=>setAmount(e.target.value)}/>
    <div className="paper-risk-inputs"><label>STOP LOSS %<input type="number" min="0.1" max="50" step="0.1" value={stopLossPct} onChange={e=>setStopLossPct(e.target.value)}/></label><label>TAKE PROFIT %<input type="number" min="0.1" max="100" step="0.1" value={takeProfitPct} onChange={e=>setTakeProfitPct(e.target.value)}/></label></div><div className="paper-quick-amounts">{[50,100,250,500].map(n=><button type="button" key={n} onClick={()=>setAmount(String(n))}>$ {n}</button>)}</div>
    <div className="paper-execution-buttons"><button type="button" className="paper-buy-button" disabled={!mark||parsed<=0||parsed>wallet.cash} onClick={()=>open('long')}><ArrowUpRight size={16}/> BUY / LONG</button><button type="button" className="paper-sell-button" disabled={!mark||parsed<=0||parsed>wallet.cash} onClick={()=>open('short')}><ArrowDownRight size={16}/> SELL / SHORT</button></div>
    <p className="paper-risk-note">Paper spot-style simulation: no leverage, fees, spread or slippage. Stop-loss and take-profit trigger from incoming live ticks; gaps may cause exit beyond the displayed level.</p><div className="paper-message">{message}</div><button type="button" className="paper-reset-button" onClick={reset}><RotateCcw size={13}/> Reset demo wallet</button>
   </div>
   <div className="paper-positions-panel"><div className="paper-subheading"><strong>Open positions</strong><span>{wallet.positions.length} ACTIVE</span></div>
    {wallet.positions.length?<div className="paper-position-list">{wallet.positions.map(p=>{const now=mark??p.entry,pnl=(p.side==='long'?now-p.entry:p.entry-now)*p.units;return <div className="paper-position-row" key={p.id}><div className="paper-position-top"><span className={p.side==='long'?'paper-side-long':'paper-side-short'}>{p.side.toUpperCase()} · {p.symbol}</span><small>{new Date(p.openedAt).toLocaleTimeString()}</small></div><div className="paper-position-values"><div><small>ENTRY</small><strong>{p.entry.toFixed(4)}</strong></div><div><small>MARK</small><strong>{now.toFixed(4)}</strong></div><div><small>AMOUNT</small><strong>{usd(p.amount)}</strong></div><div><small>OPEN P/L</small><strong className={pnl>=0?'positive-text':'negative-text'}>{pnl>=0?'+':''}{usd(pnl)}</strong></div><div><small>STOP / TARGET</small><strong>{p.stopLoss.toFixed(4)} / {p.takeProfit.toFixed(4)}</strong></div></div><button type="button" className="paper-close-button" onClick={()=>close(p)}><X size={13}/> Close position</button></div>})}</div>:<div className="paper-empty">No open positions. Place a paper order to see it here.</div>}
    <div className="paper-subheading paper-history-heading"><strong>Recent closed positions</strong><span>{wallet.history.length} CLOSED</span></div>
    {wallet.history.length?<div className="paper-history-list">{wallet.history.slice(0,6).map(t=><div className="paper-history-row" key={t.id}><span className={t.side==='long'?'paper-side-long':'paper-side-short'}>{t.side.toUpperCase()} · {t.symbol}</span><small>{new Date(t.closedAt).toLocaleString()}</small><strong className={t.pnl>=0?'positive-text':'negative-text'}>{t.pnl>=0?'+':''}{usd(t.pnl)}</strong></div>)}</div>:<div className="paper-empty compact">Closed trades will appear here.</div>}
   </div>
  </div><p className="paper-disclaimer">DEMO ONLY · $10,000 is virtual and saved in this browser. This desk does not send orders to Deriv.</p>
 </section>
}