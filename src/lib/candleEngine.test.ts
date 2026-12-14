import {describe,expect,it} from 'vitest'
import {backtestCandleStrategy,backtestCandleStrategyWithValidation,calculateWinRateEvidence,buildCandles,buildTimeCandles,evaluateCandleStrategy,type TimedCandle} from './candleEngine'
describe('candle strategy engine',()=>{
 it('aggregates observations into OHLC candles',()=>{expect(buildCandles([10,12,9,11,14,13],3)).toEqual([{open:10,high:12,low:9,close:9},{open:11,high:14,low:11,close:13}])})
 it('keeps invalid tick slots from shifting candle boundaries',()=>{expect(buildCandles([10,11,Number.NaN,20,21,22],3)).toEqual([{open:10,high:11,low:10,close:11},{open:20,high:22,low:20,close:22}])})
 it('keeps an explicit gap for a fully invalid candle window',()=>{expect(buildCandles([10,11,Number.NaN,Number.NaN,Number.POSITIVE_INFINITY,0,20,21,22],3)).toEqual([{open:10,high:11,low:10,close:11},null,{open:20,high:22,low:20,close:22}])})
 it('uses the first observation in each candle as its open',()=>{expect(buildCandles([10,12,9,11,14,13],3)).toEqual([{open:10,high:12,low:9,close:9},{open:11,high:14,low:11,close:13}])})
 it('detects rising three-candle momentum',()=>{const r=evaluateCandleStrategy(Array.from({length:36},(_,i)=>100+i*.5),'candle-streak','rise',2);expect('error'in r).toBe(false);if(!('error'in r))expect(r.signal).toBe(true)})
 it('detects upside range breakout',()=>{const r=evaluateCandleStrategy(Array.from({length:90},(_,i)=>i<60?100+Math.sin(i):105+(i-60)*1.4),'breakout','rise',2);expect('error'in r).toBe(false);if(!('error'in r))expect(r.signal).toBe(true)})
 it('rejects non-finite strategy durations instead of silently resolving no outcomes',()=>{
  const prices=Array.from({length:90},(_,i)=>100+i*.25)
  expect(evaluateCandleStrategy(prices,'candle-streak','rise',Number.NaN)).toEqual({
   error:'Strategy duration must be a finite number of candles.',
  })
  expect(evaluateCandleStrategy(prices,'candle-streak','rise',Number.POSITIVE_INFINITY)).toEqual({
   error:'Strategy duration must be a finite number of candles.',
  })
 })
 it('requires adequate history for slow indicators',()=>{expect('error'in evaluateCandleStrategy([1,2,3],'ema-cross','rise')).toBe(true)})
 it('supports all twelve implemented strategy rules',()=>{const prices=Array.from({length:360},(_,i)=>100+Math.sin(i/5)*3+i*.015);const rules=['ema-cross','rsi-reversal','breakout','candle-streak','sma-cross','macd-cross','bollinger-reversal','stochastic-reversal','atr-breakout','inside-bar','engulfing','donchian-midline'] as const;for(const rule of rules){const result=evaluateCandleStrategy(prices,rule,'rise',3);expect('error'in result,rule).toBe(false)}})
 it('does not stitch indicator history across a fully invalid candle window',()=>{const before=Array.from({length:90},(_,i)=>100+i*.1),after=Array.from({length:30},(_,i)=>120+i*.1);const result=evaluateCandleStrategy([...before,0,0,0,...after],'ema-cross','rise');expect('error'in result).toBe(true);if('error'in result)expect(result.error).toContain('10 candles')})
 it('refuses to evaluate when the latest candle window is entirely invalid',()=>{const result=evaluateCandleStrategy([...Array.from({length:30},(_,i)=>100+i),0,0,0],'candle-streak','rise');expect('error'in result).toBe(true);if('error'in result)expect(result.error).toContain('latest market observations')})
 it('rejects a sample containing no valid positive prices',()=>{expect('error'in evaluateCandleStrategy([0,Number.NaN,-1],'rsi-reversal','rise')).toBe(true)})
 it('builds aligned time candles and preserves missing intervals',()=>{
  const result=buildTimeCandles([{epoch:100,quote:10},{epoch:105,quote:12},{epoch:120,quote:9}],10)
  expect(result).toEqual([{startEpoch:100,endEpoch:110,open:10,high:12,low:10,close:12},null,{startEpoch:120,endEpoch:130,open:9,high:9,low:9,close:9}])
 })
 it('rejects invalid time-candle intervals',()=>{expect(buildTimeCandles([{epoch:100,quote:10}],0)).toEqual([])})
 it('backtests with next-candle entry and supplied net payout',()=>{
  const candles=Array.from({length:40},(_,i)=>({startEpoch:i*60,endEpoch:(i+1)*60,open:100+i,high:101+i,low:100+i,close:101+i}))
  const result=backtestCandleStrategy(candles,'candle-streak','rise',1,2,.8)
  expect('error'in result).toBe(false)
  if(!('error'in result)){expect(result.trades.length).toBeGreaterThan(0);expect(result.trades[0].entryPrice).toBeGreaterThan(0);expect(result.netProfit).toBeCloseTo(result.wins*1.6-result.losses*2,8);expect(result.assumptions.length).toBeGreaterThan(0)}
 })
 it('warms up the engulfing rule before reading the previous candle',()=>{
  const candles:TimedCandle[]=[
   {startEpoch:0,endEpoch:60,open:10,high:10.5,low:8.5,close:9},
   {startEpoch:60,endEpoch:120,open:8.8,high:10.5,low:8.5,close:10.2},
   {startEpoch:120,endEpoch:180,open:10.2,high:10.5,low:10.1,close:10.4},
  ]
  const result=backtestCandleStrategy(candles,'engulfing','rise',1,1,.8)
  expect('error'in result).toBe(false)
  if(!('error'in result)){
   expect(result.signalsFound).toBe(1)
   expect(result.trades).toHaveLength(1)
   expect(result.trades[0].outcome).toBe('win')
  }
 })
 it('does not carry backtest signals across time gaps',()=>{
  const candles:(TimedCandle|null)[]=Array.from({length:12},(_,i)=>({startEpoch:i*60,endEpoch:(i+1)*60,open:100+i,high:101+i,low:100+i,close:101+i}))
  candles.splice(5,0,null)
  const result=backtestCandleStrategy(candles,'candle-streak','rise',1,1,.8)
  expect('error'in result).toBe(false)
  if(!('error'in result))expect(result.trades.every(t=>t.signalEpoch<=t.entryEpoch&&t.entryEpoch<t.expiryEpoch)).toBe(true)
 })
 it('rejects malformed OHLC data before backtesting',()=>{
  const malformed:TimedCandle={startEpoch:0,endEpoch:60,open:10,high:9,low:8,close:10}
  const result=backtestCandleStrategy([malformed],'candle-streak','rise',1,1,.8)
  expect(result).toEqual({error:'Candle 1 has inconsistent OHLC values.'})
 })
 it('rejects non-finite candle fields and invalid time ranges',()=>{
  const nonFinite:TimedCandle={startEpoch:0,endEpoch:60,open:10,high:Number.NaN,low:9,close:10}
  const badTime:TimedCandle={startEpoch:60,endEpoch:60,open:10,high:11,low:9,close:10}
  expect(backtestCandleStrategy([nonFinite],'candle-streak','rise',1,1,.8)).toEqual({error:'Candle 1 contains a non-finite field.'})
  expect(backtestCandleStrategy([badTime],'candle-streak','rise',1,1,.8)).toEqual({error:'Candle 1 has an invalid time range.'})
 })
 it('rejects overlapping or out-of-order candles even across explicit gaps',()=>{
  const first:TimedCandle={startEpoch:0,endEpoch:60,open:10,high:11,low:9,close:10}
  const second:TimedCandle={startEpoch:50,endEpoch:110,open:10,high:11,low:9,close:10}
  expect(backtestCandleStrategy([first,null,second],'candle-streak','rise',1,1,.8)).toEqual({
   error:'Candle 3 overlaps or is out of chronological order.',
  })
 })
 it('rejects invalid payout assumptions',()=>{
  const result=backtestCandleStrategy([{startEpoch:0,endEpoch:60,open:1,high:1,low:1,close:1}],'candle-streak','rise',1,1,0)
  expect('error'in result).toBe(true)
 })

 it('splits history chronologically and only counts held-out signals out of sample',()=>{
  const candles:TimedCandle[]=Array.from({length:150},(_,i)=>({startEpoch:i*60,endEpoch:(i+1)*60,open:100+i,high:102+i,low:100+i,close:101+i}))
  const result=backtestCandleStrategyWithValidation(candles,'candle-streak','rise',1,1,.8)
  expect('error'in result).toBe(false)
  if(!('error'in result)){
   expect(result.trainingCandles).toBe(105)
   expect(result.outOfSampleCandles).toBe(45)
   expect(result.splitEpoch).toBe(candles[104].endEpoch)
   expect(result.training.trades.length).toBeGreaterThan(0)
   expect(result.outOfSample.trades.length).toBeGreaterThan(0)
   expect(result.outOfSample.trades.every(trade=>trade.signalEpoch>result.splitEpoch)).toBe(true)
  }
 })
 it('rejects too little history and invalid split ratios',()=>{
  const candles:TimedCandle[]=Array.from({length:80},(_,i)=>({startEpoch:i*60,endEpoch:(i+1)*60,open:100+i,high:102+i,low:100+i,close:101+i}))
  expect('error'in backtestCandleStrategyWithValidation(candles,'candle-streak','rise',1,1,.8)).toBe(true)
  const enough:TimedCandle[]=Array.from({length:120},(_,i)=>({startEpoch:i*60,endEpoch:(i+1)*60,open:100+i,high:102+i,low:100+i,close:101+i}))
  expect('error'in backtestCandleStrategyWithValidation(enough,'candle-streak','rise',1,1,.8,.9)).toBe(true)
 })

 it('calculates payout-adjusted break-even evidence and Wilson confidence bounds',()=>{
  const evidence=calculateWinRateEvidence(60,40,.8)
  expect(evidence.decisiveWinRate).toBe(60)
  expect(evidence.breakEvenWinRate).toBeCloseTo(55.5555556,6)
  expect(evidence.edgePercentagePoints).toBeCloseTo(4.4444444,6)
  expect(evidence.wilson95?.lower).toBeLessThan(60)
  expect(evidence.wilson95?.upper).toBeGreaterThan(60)
 })
 it('reports insufficient decisive outcomes without inventing a confidence interval',()=>{
  const evidence=calculateWinRateEvidence(0,0,.8)
  expect(evidence.decisiveWinRate).toBeNull()
  expect(evidence.edgePercentagePoints).toBeNull()
  expect(evidence.wilson95).toBeNull()
  expect(calculateWinRateEvidence(10, 5, Number.NaN).breakEvenWinRate).toBeNull()
 })

})
