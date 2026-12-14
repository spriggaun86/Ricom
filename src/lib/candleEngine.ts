export type Candle = { open:number; high:number; low:number; close:number }
export type CandleRule = 'ema-cross'|'rsi-reversal'|'breakout'|'candle-streak'|'sma-cross'|'macd-cross'|'bollinger-reversal'|'stochastic-reversal'|'atr-breakout'|'inside-bar'|'engulfing'|'donchian-midline'
export type CandleEvaluation = { signal:boolean; percent:number; candlesChecked:number; evaluatedSignals:number; resolvedSignals:number; favorableSignals:number; indicatorValue:string; summary:string; candles:Candle[]; latestPrice:number; changePercent:number; sampleQuality:'limited'|'usable'|'strong' }
export type CandleEvaluationResult = CandleEvaluation | {error:string}

export function buildCandles(prices:number[],ticksPerCandle=3):(Candle|null)[]{
 if(!Number.isInteger(ticksPerCandle)||ticksPerCandle<1)return []
 const out:(Candle|null)[]=[]
 // Preserve original observation indexes: invalid ticks consume their slot instead of shifting later candle boundaries.
 for(let start=0;start<prices.length;start+=ticksPerCandle){const slice=prices.slice(start,start+ticksPerCandle).filter(v=>Number.isFinite(v)&&v>0);if(!slice.length){out.push(null);continue}const open=slice[0],close=slice[slice.length-1];out.push({open,high:Math.max(...slice),low:Math.min(...slice),close})}
 return out
}
function ema(v:number[],period:number,end=v.length-1){const start=Math.max(0,end-period*4),alpha=2/(period+1);let x=v[start];for(let i=start+1;i<=end;i++)x=v[i]*alpha+x*(1-alpha);return x}
function sma(v:number[],period:number,end=v.length-1){const a=v.slice(Math.max(0,end-period+1),end+1);return a.reduce((s,n)=>s+n,0)/a.length}
function rsi(v:number[],period=14,end=v.length-1){const start=Math.max(1,end-period+1);let up=0,down=0;for(let i=start;i<=end;i++){const d=v[i]-v[i-1];if(d>0)up+=d;else down-=d}if(!down)return up?100:50;if(!up)return 0;return 100-100/(1+up/down)}
function macd(v:number[],end=v.length-1){const line=ema(v,12,end)-ema(v,26,end);const history:number[]=[];for(let i=Math.max(25,end-35);i<=end;i++)history.push(ema(v,12,i)-ema(v,26,i));return {line,signal:ema(history,9)}}
function bands(v:number[],period=20,end=v.length-1){const slice=v.slice(end-period+1,end+1),mean=sma(v,period,end),sd=Math.sqrt(slice.reduce((s,n)=>(s+(n-mean)**2),0)/slice.length);return {mid:mean,upper:mean+2*sd,lower:mean-2*sd}}
function trueRange(c:Candle,prev:number){return Math.max(c.high-c.low,Math.abs(c.high-prev),Math.abs(c.low-prev))}
function ruleAt(c:Candle[],i:number,rule:CandleRule,d:'rise'|'fall'):{match:boolean;value:string;required:number}{
 const closes=c.slice(0,i+1).map(x=>x.close),cur=c[i],prev=c[i-1],need=(n:number)=>({match:false,value:'Warming up',required:n})
 if(rule==='ema-cross'){if(i<25)return need(26);const f=ema(closes,9,i),s=ema(closes,21,i);return {match:d==='rise'?f>s:f<s,value:`EMA 9 ${f.toFixed(4)} · EMA 21 ${s.toFixed(4)}`,required:26}}
 if(rule==='sma-cross'){if(i<49)return need(50);const f=sma(closes,20,i),s=sma(closes,50,i);return {match:d==='rise'?f>s:f<s,value:`SMA 20 ${f.toFixed(4)} · SMA 50 ${s.toFixed(4)}`,required:50}}
 if(rule==='rsi-reversal'){if(i<14)return need(15);const n=rsi(closes,14,i);return {match:d==='rise'?n<30:n>70,value:`RSI 14 · ${n.toFixed(1)} · ${n<30?'oversold':n>70?'overbought':'neutral'}`,required:15}}
 if(rule==='macd-cross'){if(i<34)return need(35);const m=macd(closes,i);return {match:d==='rise'?m.line>m.signal:m.line<m.signal,value:`MACD ${m.line.toFixed(5)} · signal ${m.signal.toFixed(5)}`,required:35}}
 if(rule==='bollinger-reversal'){if(i<19)return need(20);const b=bands(closes,20,i);return {match:d==='rise'?cur.close<=b.lower:cur.close>=b.upper,value:`Close ${cur.close.toFixed(4)} · bands ${b.lower.toFixed(4)} / ${b.upper.toFixed(4)}`,required:20}}
 if(rule==='stochastic-reversal'){if(i<13)return need(14);const w=c.slice(i-13,i+1),lo=Math.min(...w.map(x=>x.low)),hi=Math.max(...w.map(x=>x.high)),k=hi===lo?50:(cur.close-lo)/(hi-lo)*100;return {match:d==='rise'?k<20:k>80,value:`%K 14 · ${k.toFixed(1)}`,required:14}}
 if(rule==='breakout'||rule==='atr-breakout'||rule==='donchian-midline'){if(i<20)return need(21);const prior=c.slice(i-20,i),hi=Math.max(...prior.map(x=>x.high)),lo=Math.min(...prior.map(x=>x.low));if(rule==='breakout')return {match:d==='rise'?cur.close>hi:cur.close<lo,value:`Close ${cur.close.toFixed(4)} · prior range ${lo.toFixed(4)}–${hi.toFixed(4)}`,required:21};if(rule==='donchian-midline'){const mid=(hi+lo)/2;return {match:d==='rise'?cur.close>mid:cur.close<mid,value:`Donchian midpoint ${mid.toFixed(4)}`,required:21}}const tr=c.slice(i-13,i+1).reduce((s,x,j,a)=>s+trueRange(x,j?a[j-1].close:x.open),0)/14;return {match:d==='rise'?cur.close>hi+tr*.1:cur.close<lo-tr*.1,value:`ATR(14) ${tr.toFixed(5)} · breakout threshold buffered`,required:21}}
 if(rule==='candle-streak'){if(i<2)return need(3);const recent=c.slice(i-2,i+1),match=recent.every(x=>d==='rise'?x.close>x.open:x.close<x.open);return {match,value:`${recent.filter(x=>x.close!==x.open).length}/3 directional candles`,required:3}}
 if(rule==='inside-bar'){if(i<1)return need(2);const match=cur.high<prev.high&&cur.low>prev.low;return {match,value:`Current range ${(cur.high-cur.low).toFixed(5)} vs previous ${(prev.high-prev.low).toFixed(5)}`,required:2}}
 if(rule==='engulfing'&&i<1)return need(2)
 const body=Math.abs(cur.close-cur.open),prevBody=Math.abs(prev.close-prev.open),bull=prev.close<prev.open&&cur.close>cur.open&&cur.open<=prev.close&&cur.close>=prev.open&&body>=prevBody*.8,bear=prev.close>prev.open&&cur.close<cur.open&&cur.open>=prev.close&&cur.close<=prev.open&&body>=prevBody*.8;return {match:d==='rise'?bull:bear,value:`Body ${body.toFixed(5)} · previous body ${prevBody.toFixed(5)}`,required:2}
}
const names:Record<CandleRule,string>={'ema-cross':'EMA 9/21 trend','sma-cross':'SMA 20/50 trend','rsi-reversal':'RSI 14 reversal',breakout:'20-candle range breakout','candle-streak':'Three-candle momentum','macd-cross':'MACD 12/26/9','bollinger-reversal':'Bollinger band reversal','stochastic-reversal':'Stochastic 14 reversal','atr-breakout':'ATR-buffered breakout','inside-bar':'Inside-bar compression','engulfing':'Bullish/bearish engulfing','donchian-midline':'Donchian channel bias'}
export function evaluateCandleStrategy(prices:number[],rule:CandleRule,direction:'rise'|'fall',duration=3):CandleEvaluationResult{
 if(!Number.isFinite(duration))return {error:'Strategy duration must be a finite number of candles.'}
 if(!prices.length||!prices.some(v=>Number.isFinite(v)&&v>0))return {error:'Add valid, positive market prices before running the candle engine.'}
 const built=buildCandles(prices,3)
 // A fully invalid candle is a real data gap. Never stitch indicator history or forward outcomes across it.
 const lastGap=built.lastIndexOf(null)
 const recentWindow=built.slice(lastGap+1)
 const candles=recentWindow.filter((c):c is Candle=>c!==null)
 if(!candles.length)return {error:'The latest market observations are invalid or incomplete. Wait for fresh ticks before testing.'}
 const latestIndex=candles.length-1,latestRule=ruleAt(candles,latestIndex,rule,direction),minimum=latestRule.required
 if(candles.length<minimum)return {error:`${names[rule]} needs at least ${minimum} consecutive candles (${minimum*3} observations) after the latest data gap. Current clean sample: ${candles.length} candles.`}
 const horizon=Math.max(1,Math.min(20,Math.round(duration)));let evaluatedSignals=0,resolvedSignals=0,favorableSignals=0,checked=0
 for(let i=minimum-1;i<candles.length;i++){const test=ruleAt(candles,i,rule,direction);checked++;if(!test.match)continue;evaluatedSignals++;if(i+horizon<candles.length){resolvedSignals++;const delta=candles[i+horizon].close-candles[i].close;if(direction==='rise'?delta>0:delta<0)favorableSignals++}}
 const percent=resolvedSignals?Math.round(favorableSignals/resolvedSignals*100):0,first=candles[0].open,last=candles[candles.length-1].close,changePercent=first?((last-first)/first)*100:0
 return {signal:latestRule.match,percent,candlesChecked:checked,evaluatedSignals,resolvedSignals,favorableSignals,indicatorValue:latestRule.value,summary:`${names[rule]} · ${latestRule.match?'condition active':'condition inactive'}`,candles,latestPrice:last,changePercent,sampleQuality:candles.length>=minimum+50?'strong':candles.length>=minimum+10?'usable':'limited'}
}


export type MarketTick = { epoch:number; quote:number }
export type TimedCandle = Candle & { startEpoch:number; endEpoch:number }
export type BacktestTrade = { signalEpoch:number; entryEpoch:number; expiryEpoch:number; entryPrice:number; exitPrice:number; outcome:'win'|'loss'|'tie'; profit:number }
export type WinRateEvidence = {
 decisiveWinRate:number|null
 breakEvenWinRate:number|null
 edgePercentagePoints:number|null
 wilson95:{lower:number;upper:number}|null
}
export function calculateWinRateEvidence(wins:number,losses:number,payoutRate:number):WinRateEvidence{
 const validPayout=Number.isFinite(payoutRate)&&payoutRate>0
 const breakEvenWinRate=validPayout?100/(1+payoutRate):null
 const n=wins+losses
 if(!Number.isInteger(wins)||!Number.isInteger(losses)||wins<0||losses<0||!validPayout||n===0){
  return {decisiveWinRate:null,breakEvenWinRate,edgePercentagePoints:null,wilson95:null}
 }
 const p=wins/n,z=1.96,z2=z*z,denominator=1+z2/n
 const center=p+z2/(2*n)
 const margin=z*Math.sqrt((p*(1-p)/n)+(z2/(4*n*n)))
 return {
  decisiveWinRate:p*100,
  breakEvenWinRate,
  edgePercentagePoints:(p*100)-(breakEvenWinRate as number),
  wilson95:{lower:Math.max(0,(center-margin)/denominator)*100,upper:Math.min(1,(center+margin)/denominator)*100},
 }
}
export type BacktestResult = { trades:BacktestTrade[]; signalsFound:number; wins:number; losses:number; ties:number; winRate:number; netProfit:number; grossProfit:number; stakeTotal:number; returnOnStake:number; maxDrawdown:number; expectancy:number; payoutRate:number; stake:number; expiryCandles:number; evidence:WinRateEvidence; assumptions:string[] }
export type BacktestResultOrError = BacktestResult | {error:string}

/** Build aligned OHLC candles from Unix-second market ticks. Missing intervals remain explicit null gaps. */
export function buildTimeCandles(ticks:MarketTick[],intervalSeconds:number):(TimedCandle|null)[]{
 if(!Number.isInteger(intervalSeconds)||intervalSeconds<1)return []
 const valid=ticks.filter(t=>Number.isFinite(t.epoch)&&t.epoch>0&&Number.isFinite(t.quote)&&t.quote>0).slice().sort((a,b)=>a.epoch-b.epoch)
 if(!valid.length)return []
 const buckets=new Map<number,number[]>()
 for(const tick of valid){const start=Math.floor(tick.epoch/intervalSeconds)*intervalSeconds;const values=buckets.get(start)||[];values.push(tick.quote);buckets.set(start,values)}
 const first=Math.min(...buckets.keys()),last=Math.max(...buckets.keys()),out:(TimedCandle|null)[]=[]
 for(let start=first;start<=last;start+=intervalSeconds){const values=buckets.get(start);if(!values?.length){out.push(null);continue}out.push({startEpoch:start,endEpoch:start+intervalSeconds,open:values[0],high:Math.max(...values),low:Math.min(...values),close:values[values.length-1]})}
 return out
}

/**
 * Historical binary-direction research. Signals are known at candle close; entry is the next candle open.
 * payoutRate is NET profit per unit stake on a win, sourced from a broker quote by the caller.
 * This is a simplified research model, not an execution simulator or a profitability guarantee.
 */
function validateBacktestCandles(input:(TimedCandle|null)[]):string|null{
 let previousEnd:number|null=null
 for(let i=0;i<input.length;i++){
  const candle=input[i]
  if(candle===null){previousEnd=null;continue}
  const values=[candle.startEpoch,candle.endEpoch,candle.open,candle.high,candle.low,candle.close]
  if(!values.every(Number.isFinite))return `Candle ${i+1} contains a non-finite field.`
  if(!Number.isInteger(candle.startEpoch)||!Number.isInteger(candle.endEpoch)||candle.startEpoch<0||candle.endEpoch<=candle.startEpoch)return `Candle ${i+1} has an invalid time range.`
  if(candle.open<=0||candle.high<=0||candle.low<=0||candle.close<=0)return `Candle ${i+1} contains a non-positive price.`
  if(candle.high<Math.max(candle.open,candle.close,candle.low)||candle.low>Math.min(candle.open,candle.close,candle.high))return `Candle ${i+1} has inconsistent OHLC values.`
  if(previousEnd!==null&&candle.startEpoch<previousEnd)return `Candle ${i+1} overlaps or is out of chronological order.`
  previousEnd=candle.endEpoch
 }
 return null
}
export function backtestCandleStrategy(input:(TimedCandle|null)[],rule:CandleRule,direction:'rise'|'fall',expiryCandles:number,stake:number,payoutRate:number,signalStartEpoch=0):BacktestResultOrError{
 const candleError=validateBacktestCandles(input);if(candleError)return {error:candleError}
 if(!Number.isInteger(expiryCandles)||expiryCandles<1||expiryCandles>100)return {error:'Expiry must be a whole number of candles between 1 and 100.'}
 if(!Number.isFinite(stake)||stake<=0||stake>1000000)return {error:'Stake must be positive and no greater than 1,000,000 in the selected account currency.'}
 if(!Number.isFinite(payoutRate)||payoutRate<=0||payoutRate>10)return {error:'Net payout rate must be greater than 0 and no greater than 10. Use a broker-quoted rate.'}
 if(!Number.isFinite(signalStartEpoch)||signalStartEpoch<0)return {error:'The backtest start timestamp must be a valid non-negative epoch.'}
 if(!input.length||!input.some(c=>c!==null))return {error:'No valid time-based candles were supplied.'}
 const trades:BacktestTrade[]=[];let signalsFound=0,equity=0,peak=0,maxDrawdown=0
 let segment:TimedCandle[]=[]
 const flush=()=>{
  if(!segment.length)return
  for(let i=0;i<segment.length-expiryCandles;i++){
   if(segment[i].startEpoch<signalStartEpoch)continue
   const rule=ruleAt(segment,i,ruleName,direction)
   if(!rule.match)continue
   signalsFound++
   const entry=segment[i+1],exit=segment[i+expiryCandles]
   if(!entry||!exit||!Number.isFinite(entry.open)||!Number.isFinite(exit.close)||entry.open<=0||exit.close<=0)continue
   const delta=exit.close-entry.open
   const outcome=delta===0?'tie':(direction==='rise'?delta>0:delta<0)?'win':'loss'
   const profit=outcome==='win'?stake*payoutRate:outcome==='loss'?-stake:0
   trades.push({signalEpoch:segment[i].endEpoch,entryEpoch:entry.startEpoch,expiryEpoch:exit.endEpoch,entryPrice:entry.open,exitPrice:exit.close,outcome,profit})
   equity+=profit;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,peak-equity)
  }
 }
 const ruleName=rule
 for(const candle of input){if(candle)segment.push(candle);else{flush();segment=[]}}
 flush()
 const wins=trades.filter(t=>t.outcome==='win').length,losses=trades.filter(t=>t.outcome==='loss').length,ties=trades.filter(t=>t.outcome==='tie').length
 const stakeTotal=trades.length*stake,netProfit=trades.reduce((sum,t)=>sum+t.profit,0),grossProfit=trades.filter(t=>t.profit>0).reduce((sum,t)=>sum+t.profit,0)
 return {trades,signalsFound,wins,losses,ties,winRate:trades.length?(wins/trades.length)*100:0,netProfit,grossProfit,stakeTotal,returnOnStake:stakeTotal?(netProfit/stakeTotal)*100:0,maxDrawdown,expectancy:trades.length?netProfit/trades.length:0,payoutRate,stake,expiryCandles,evidence:calculateWinRateEvidence(wins,losses,payoutRate),assumptions:['Signals are evaluated only after candle close.','Entry is assumed at the next candle open; exit is the close after the configured expiry candles.','Win profit uses the supplied NET payout rate; loss is the full stake; ties refund stake.','No spread, slippage, latency, rejected orders, fees or quote changes are modelled.','Results are historical research, not a forecast or broker execution record.']}
}


export type BacktestValidationResult = {
 training: BacktestResult
 outOfSample: BacktestResult
 splitEpoch: number
 trainingCandles: number
 outOfSampleCandles: number
 warnings: string[]
}
export type BacktestValidationResultOrError = BacktestValidationResult | { error: string }

/**
 * Chronological 70/30 validation. The test period keeps earlier candles available only as
 * indicator warm-up; signals are counted only from the held-out period onward.
 */
export function backtestCandleStrategyWithValidation(
 input:(TimedCandle|null)[],
 rule:CandleRule,
 direction:'rise'|'fall',
 expiryCandles:number,
 stake:number,
 payoutRate:number,
 trainingRatio=.7,
):BacktestValidationResultOrError{
 if(!Number.isFinite(trainingRatio)||trainingRatio<.6||trainingRatio>.8)return {error:'Training split must be between 60% and 80%.'}
 const validCount=input.filter((c):c is TimedCandle=>c!==null).length
 if(validCount<100)return {error:`Out-of-sample validation needs at least 100 valid candles. Current sample: ${validCount}.`}
 const trainingTarget=Math.floor(validCount*trainingRatio)
 let seen=0,splitIndex=-1
 for(let i=0;i<input.length;i++){
  if(input[i]!==null){seen++;if(seen===trainingTarget){splitIndex=i;break}}
 }
 if(splitIndex<0||!input[splitIndex])return {error:'Could not establish a chronological training/test boundary.'}
 const splitCandle=input[splitIndex] as TimedCandle
 const trainingInput=input.slice(0,splitIndex+1)
 const training=backtestCandleStrategy(trainingInput,rule,direction,expiryCandles,stake,payoutRate)
 if('error'in training)return training
 const outOfSample=backtestCandleStrategy(input,rule,direction,expiryCandles,stake,payoutRate,splitCandle.endEpoch)
 if('error'in outOfSample)return outOfSample
 const outOfSampleCandles=validCount-trainingTarget
 const warnings:string[]=[]
 if(outOfSample.trades.length<30)warnings.push('Fewer than 30 completed out-of-sample trades: treat the result as limited evidence.')
 if(training.trades.length<30)warnings.push('Fewer than 30 completed training trades: the in-sample estimate is unstable.')
 if(!outOfSample.trades.length)warnings.push('No completed signals were found in the held-out period.')
 return {training,outOfSample,splitEpoch:splitCandle.endEpoch,trainingCandles:trainingTarget,outOfSampleCandles,warnings}
}
