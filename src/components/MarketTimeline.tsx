import { useEffect, useRef, useState } from 'react'
import { Wifi, WifiOff } from 'lucide-react'
import { STALE_AFTER_MS, isQuoteFresh, normalizeSymbols, parseTick, type MarketSymbol, type Tick } from '../lib/marketFeed'
type ContractItem = { contract_type: string; contract_category: string }
const endpoint = 'wss://api.derivws.com/trading/v1/options/ws/public'

export default function MarketTimeline({ onTicksChange, onMarketChange, onFreshnessChange, onTick }: { onTicksChange?: (ticks: number[]) => void; onMarketChange?: (market: { symbol:string; name:string; decimals:number }) => void; onFreshnessChange?: (fresh: boolean) => void; onTick?: (tick: { quote: number; epoch: number }) => void }) {
  const [symbols,setSymbols]=useState<MarketSymbol[]>([])
  const [symbol,setSymbol]=useState('1HZ100V')
  const [ticks,setTicks]=useState<Tick[]>([])
  const [contracts,setContracts]=useState<ContractItem[]>([])
  const [status,setStatus]=useState<'connecting'|'live'|'offline'>('connecting')
  const [error,setError]=useState('')
  const [fresh,setFresh]=useState(false)
  const [marketGroup,setMarketGroup]=useState('ALL')
  const [marketSearch,setMarketSearch]=useState('')
  const lastLiveAt=useRef<number|null>(null)
  useEffect(()=>{
    let socket:WebSocket|undefined
    let retry:number|undefined
    let alive=true
    const connect=()=>{
      setStatus('connecting')
      lastLiveAt.current=null
      setFresh(false)
      socket=new WebSocket(endpoint)
      socket.onopen=()=>{
        if(!alive)return
        setError('')
        socket?.send(JSON.stringify({active_symbols:'brief',req_id:1}))
        socket?.send(JSON.stringify({ticks_history:symbol,count:500,end:'latest',style:'ticks',req_id:2}))
        socket?.send(JSON.stringify({ticks:symbol,subscribe:1,req_id:3}))
        socket?.send(JSON.stringify({contracts_for:symbol,req_id:4}))
      }
      socket.onmessage=event=>{
        if(!alive)return
        try{
          const data=JSON.parse(event.data)
          if(data.error){setError('Market data is temporarily unavailable. Reconnecting…');return}
          if(data.msg_type==='active_symbols'){
            const list=normalizeSymbols(data.active_symbols)
            setSymbols(list)
            if(list.length&&!list.some(item=>item.symbol===symbol)){
              const first=list.find(item=>item.market==='synthetic_index')||list.find(item=>item.market==='forex')||list[0]
              if(first)setSymbol(first.symbol)
            }
          }
          if(data.msg_type==='history'&&data.history){
            const prices=data.history.prices||[]
            const times=data.history.times||[]
            const historyTicks=prices.flatMap((quote:number,i:number)=>{
              const tick=parseTick(quote,times[i])
              return tick?[tick]:[]
            }).slice(-500)
            setTicks(historyTicks)
          }
          if(data.msg_type==='tick'&&data.tick){
            const tick=parseTick(data.tick.quote,data.tick.epoch)
            if(tick){
              onTick?.({ quote: tick.quote, epoch: tick.epoch })
              setTicks(current=>[...current,tick].slice(-500))
              lastLiveAt.current=Date.now()
              setFresh(true)
              setStatus('live')
            }
          }
          if(data.msg_type==='contracts_for'&&data.contracts_for)setContracts((data.contracts_for.available||[]) as ContractItem[])
        }catch{setError('Could not read market response')}
      }
      socket.onerror=()=>{if(alive){lastLiveAt.current=null;setFresh(false);setStatus('offline');setError('Market connection interrupted')}}
      socket.onclose=()=>{if(alive){lastLiveAt.current=null;setFresh(false);setStatus('offline');retry=window.setTimeout(connect,4000)}}
    }
    setTicks([])
    onTicksChange?.([])
    setContracts([])
    connect()
    return ()=>{alive=false;if(retry)window.clearTimeout(retry);socket?.close()}
  },[symbol,onTicksChange,onTick])
  useEffect(()=>{ onTicksChange?.(ticks.map(tick=>tick.quote)) },[ticks,onTicksChange])
  // Expire the quote when live ticks stop arriving (silent socket stall, market closed, throttled tab).
  useEffect(()=>{
    const timer=window.setInterval(()=>{
      if(lastLiveAt.current!==null&&!isQuoteFresh(lastLiveAt.current,Date.now())){lastLiveAt.current=null;setFresh(false)}
    },2000)
    return ()=>window.clearInterval(timer)
  },[])
  useEffect(()=>{
    onFreshnessChange?.(fresh)
    return ()=>{ if(fresh) onFreshnessChange?.(false) }
  },[fresh,onFreshnessChange])
  const displayStatus=status==='live'&&!fresh?'stale':status

  const values=ticks.map(t=>t.quote).filter(Number.isFinite)
  const min=values.length?Math.min(...values):0
  const max=values.length?Math.max(...values):0
  const points=values.map((v,i)=>`${values.length<2?0:i/(values.length-1)*100},${max===min?50:92-(v-min)/(max-min)*84}`).join(' ')
  const current=ticks[ticks.length-1]
  const previous=ticks[ticks.length-2]
  const change=current&&previous?current.quote-previous.quote:0
  const sampleChange=values.length>1?values[values.length-1]-values[0]:0
  const sampleChangePct=values.length>1&&values[0]!==0?sampleChange/values[0]*100:0
  const averageTickMove=values.length>1?values.slice(1).reduce((sum,value,index)=>sum+Math.abs(value-values[index]),0)/(values.length-1):0
  const rangePct=min>0?(max-min)/min*100:0
  const lastUpdate=current?.epoch?new Date(current.epoch*1000).toLocaleTimeString(): 'Waiting'
  const marketSymbols=symbols
  const selected=symbols.find(item=>item.symbol===symbol)
  const marketGroups=[...new Set(marketSymbols.map(item=>item.market))]
  const visibleMarkets=marketSymbols.filter(item=>
    (marketGroup==='ALL'||item.market===marketGroup) &&
    (!marketSearch.trim()||`${item.display_name} ${item.symbol}`.toLowerCase().includes(marketSearch.trim().toLowerCase()))
  ).slice(0,80)
  const groupLabel=(group:string)=>group==='ALL'?'All markets':group.replaceAll('_',' ')
  useEffect(()=>{if(selected)onMarketChange?.({symbol:selected.symbol,name:selected.display_name,decimals:selected.decimals})},[selected?.symbol,selected?.display_name,onMarketChange])
  const decimals=selected ? selected.decimals : 2
  const binaryContracts=contracts.filter(item=>item.contract_category==='callput'||['CALL','PUT','HIGHER','LOWER','DIGITMATCH','DIGITDIFF','DIGITOVER','DIGITUNDER','DIGITODD','DIGITEVEN'].includes(item.contract_type))
  const contractNames=[...new Set(binaryContracts.map(item=>item.contract_type))]
  return <section className="panel chart-panel market-timeline">
    <div className="panel-heading"><div><div className="panel-kicker">DERIV PUBLIC MARKET DATA</div><h2>Live market timeline</h2></div><span className={`market-status ${displayStatus}`}>{displayStatus==='live'?<Wifi size={13}/>:<WifiOff size={13}/>} {displayStatus==='live'?'LIVE FEED':displayStatus==='stale'?'STALE QUOTE':displayStatus.toUpperCase()}</span></div>
    <div className="broker-market-browser">
      <div className="broker-market-browser-head">
        <div><strong>MARKET WATCH</strong><small>{marketSymbols.length ? `${marketSymbols.length} instruments available from Deriv` : 'Loading Deriv instruments…'}</small></div>
        <input aria-label="Search markets" placeholder="Search symbol or market" value={marketSearch} onChange={e=>setMarketSearch(e.target.value)}/>
      </div>
      <div className="broker-market-filters" role="group" aria-label="Market categories">
        <button type="button" className={marketGroup==='ALL'?'active':''} onClick={()=>setMarketGroup('ALL')}>All</button>
        {marketGroups.map(group=><button type="button" key={group} className={marketGroup===group?'active':''} onClick={()=>setMarketGroup(group)}>{groupLabel(group)}</button>)}
      </div>
      <div className="broker-market-grid">
        {visibleMarkets.map(item=><button type="button" key={item.symbol} className={item.symbol===symbol?'broker-market-card selected':'broker-market-card'} onClick={()=>setSymbol(item.symbol)}>
          <span className="broker-market-card-top"><strong>{item.symbol}</strong><i>{item.symbol===symbol?'SELECTED':'OPEN'}</i></span>
          <span className="broker-market-card-name">{item.display_name}</span>
          <span className="broker-market-card-type">{groupLabel(item.market)}</span>
          {item.symbol===symbol&&current&&<span className="broker-market-card-price">{current.quote.toFixed(item.decimals)}</span>}
        </button>)}
        {!visibleMarkets.length&&<div className="broker-market-empty">{marketSymbols.length?'No instruments match that search.':'Waiting for Deriv market list…'}</div>}
      </div>
      <div className="broker-market-selected"><span>SELECTED INSTRUMENT</span><strong>{selected?.display_name||symbol}</strong><small>{symbol} · {selected?groupLabel(selected.market):'Deriv market'}</small></div>
    </div>
    <div className="market-price"><strong>{current?current.quote.toFixed(decimals):'—'}</strong><span className={change>=0?'positive-text':'negative-text'}>{current&&previous?`${change>=0?'+':''}${change.toFixed(decimals)}`:'Waiting for ticks'}</span></div>
    <div className="chart-wrap market-chart"><div className="chart-y-labels"><span>{max?max.toFixed(decimals):'—'}</span><span>{values.length?((max+min)/2).toFixed(decimals):'—'}</span><span>{min?min.toFixed(decimals):'—'}</span></div><svg className="chart-svg" viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Live Deriv market price chart"><polyline points={points} fill="none" stroke="#e99a57" strokeWidth="1.7" vectorEffect="non-scaling-stroke"/></svg><div className="chart-x-labels"><span>Oldest</span><span>Recent</span><span>Live</span></div></div>
    <div className="chart-foot"><span><i className="legend-line"/> {ticks.length} price observations</span><span>{selected?.submarket||'Deriv'} · public feed</span></div>
    <div className="market-insights"><div><small>OBSERVED NET MOVE</small><strong className={sampleChange>=0?'positive-text':'negative-text'}>{sampleChange>=0?'+':''}{sampleChange.toFixed(decimals)} ({sampleChangePct>=0?'+':''}{sampleChangePct.toFixed(2)}%)</strong></div><div><small>OBSERVED RANGE</small><strong>{rangePct.toFixed(2)}%</strong></div><div><small>AVERAGE TICK CHANGE</small><strong>{averageTickMove.toFixed(decimals)}</strong></div><div><small>LAST UPDATE</small><strong>{lastUpdate}</strong></div></div>
    <div className="contract-info"><div><strong>Available Deriv contract types</strong><span>{contractNames.length?contractNames.join(' · '):'Checking available contracts…'}</span></div><small>{binaryContracts.length?`${binaryContracts.length} contract types listed for this market`:'No contract list returned for this symbol'}</small></div>
    {displayStatus==='stale'&&<p className="market-error">No live tick received for over {STALE_AFTER_MS/1000} seconds. The displayed price may be out of date and is not used for paper orders or live tests until fresh ticks arrive</p>}
    {error&&<p className="market-error">{error}. Check your connection or choose another market.</p>}
    <p className="market-disclaimer">Read-only market data and contract availability from Deriv. This does not request quotes or place trades. Only currently active symbols exposed by Deriv are listed.</p>
  </section>
}
