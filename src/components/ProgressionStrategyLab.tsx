import { useMemo,useState } from 'react'
type Mode='martingale'|'reverse-martingale'
type Outcome='W'|'L'
function run(base:number,mult:number,steps:number,cap:number,lossLimit:number,profitLimit:number,seq:Outcome[],mode:Mode){
 let stake=base,net=0,wins=0,losses=0,peak=0,drawdown=0,stop='Sequence completed'
 const rows:{n:number;o:Outcome;stake:number;net:number;next:number}[]=[]
 for(let i=0;i<seq.length&&i<steps;i++){
  if(net<=-lossLimit){stop='Stop-loss reached';break} if(net>=profitLimit){stop='Take-profit reached';break} if(stake>cap){stop='Stake cap reached';break}
  const o=seq[i];net+=o==='W'?stake*.8:-stake;if(o==='W')wins++;else losses++
  peak=Math.max(peak,net);drawdown=Math.max(drawdown,peak-net)
  const next=o===(mode==='martingale'?'L':'W')?Math.min(cap,stake*mult):base
  rows.push({n:i+1,o,stake,net,next});stake=next
 }
 if(rows.length>=steps)stop='Maximum steps reached'
 return{rows,net,wins,losses,drawdown,stop}
}
export default function ProgressionStrategyLab(){
 const[mode,setMode]=useState<Mode>('martingale'),[base,B]=useState('1'),[mult,M]=useState('2'),[steps,S]=useState('8'),[cap,C]=useState('20'),[loss,L]=useState('15'),[profit,P]=useState('5'),[sequence,Q]=useState('LLWWLWLW')
 const seq=sequence.split('') as Outcome[],valid=Number(base)>0&&Number(mult)>1&&Number(steps)>=1&&Number(cap)>=Number(base)&&Number(loss)>0&&Number(profit)>0
 const r=useMemo(()=>valid?run(+base,+mult,Math.min(50,+steps),+cap,+loss,+profit,seq,mode):null,[base,mult,steps,cap,loss,profit,sequence,mode,valid])
 const fmt=(n:number)=>(n<0?'−':'＋')+'USD '+Math.abs(n).toFixed(2)
 return <section className="panel progression-panel"><div className="panel-heading"><div><div className="panel-kicker">STAKE MANAGEMENT LAB · SIMULATION ONLY</div><h2>Martingale & reverse Martingale</h2></div><span className="billing-status">RESEARCH</span></div>
 <p className="billing-footnote">Compare stake progression on a supplied win/loss sequence. Martingale can escalate losses quickly; reverse Martingale can give back accumulated gains. This is not a live execution control.</p>
 <div className="progression-switch"><button className={mode==='martingale'?'active':''} onClick={()=>setMode('martingale')}>Martingale</button><button className={mode==='reverse-martingale'?'active':''} onClick={()=>setMode('reverse-martingale')}>Reverse Martingale</button></div>
 <div className="progression-explainer"><strong>{mode==='martingale'?'Loss → increase stake · Win → reset':'Win → increase stake · Loss → reset'}</strong><span>{mode==='martingale'?'Loss raises next stake; a win resets to base.':'Win raises next stake; a loss resets to base.'}</span></div>
 <div className="progression-fields">{[['Base stake',base,B],['Multiplier',mult,M],['Maximum steps',steps,S],['Stake cap',cap,C],['Stop-loss',loss,L],['Take-profit',profit,P]].map(([label,value,set]:any)=><label key={label}>{label}<input type="number" min="0.1" step="0.1" value={value} onChange={e=>set(e.target.value)}/></label>)}</div>
 <div className="field-group"><label>TEST SEQUENCE · W = WIN, L = LOSS</label><input value={sequence} maxLength={100} onChange={e=>Q(e.target.value.toUpperCase().replace(/[^WL]/g,'').slice(0,100))}/><small className="field-hint">Illustrative payout assumes 80% profit on a winning stake.</small></div>
 {!valid&&<p className="market-error">Multiplier must exceed 1 and stake cap must cover the base stake.</p>}
 {r&&<><div className="progression-summary"><div><small>NET RESULT</small><strong className={r.net>=0?'positive-text':'negative-text'}>{fmt(r.net)}</strong></div><div><small>WINS / LOSSES</small><strong>{r.wins} / {r.losses}</strong></div><div><small>WORST DRAWDOWN</small><strong className="negative-text">USD {r.drawdown.toFixed(2)}</strong></div></div>
 <div className="progression-table"><div className="progression-row progression-head"><span>#</span><span>OUTCOME</span><span>STAKE</span><span>NET</span><span>NEXT</span></div>{r.rows.map(x=><div className="progression-row" key={x.n}><span>{x.n}</span><span className={x.o==='W'?'positive-text':'negative-text'}>{x.o==='W'?'WIN':'LOSS'}</span><span>USD {x.stake.toFixed(2)}</span><span className={x.net>=0?'positive-text':'negative-text'}>{fmt(x.net)}</span><span>USD {x.next.toFixed(2)}</span></div>)}</div><div className="run-message"><span className="message-dot"/>{r.stop} · {r.rows.length} of {seq.length} outcomes simulated</div></>}
 <small className="field-hint">A capped simulation is not a guarantee of safety or profitability. Progression does not change the underlying probability or payout edge.</small></section>
}
