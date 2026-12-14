import {describe,expect,it} from 'vitest'
import {buildCandles,evaluateCandleStrategy} from './candleEngine'
describe('candle strategy engine',()=>{
 it('aggregates observations into OHLC candles',()=>{expect(buildCandles([10,12,9,11,14,13],3)).toEqual([{open:10,high:12,low:9,close:9},{open:11,high:14,low:11,close:13}])})
 it('keeps invalid tick slots from shifting candle boundaries',()=>{expect(buildCandles([10,11,Number.NaN,20,21,22],3)).toEqual([{open:10,high:11,low:10,close:11},{open:20,high:22,low:20,close:22}])})
 it('keeps an explicit gap for a fully invalid candle window',()=>{expect(buildCandles([10,11,Number.NaN,Number.NaN,Number.POSITIVE_INFINITY,0,20,21,22],3)).toEqual([{open:10,high:11,low:10,close:11},null,{open:20,high:22,low:20,close:22}])})
 it('uses the first observation in each candle as its open',()=>{expect(buildCandles([10,12,9,11,14,13],3)).toEqual([{open:10,high:12,low:9,close:9},{open:11,high:14,low:11,close:13}])})
 it('detects rising three-candle momentum',()=>{const r=evaluateCandleStrategy(Array.from({length:36},(_,i)=>100+i*.5),'candle-streak','rise',2);expect('error'in r).toBe(false);if(!('error'in r))expect(r.signal).toBe(true)})
 it('detects upside range breakout',()=>{const r=evaluateCandleStrategy(Array.from({length:90},(_,i)=>i<60?100+Math.sin(i):105+(i-60)*1.4),'breakout','rise',2);expect('error'in r).toBe(false);if(!('error'in r))expect(r.signal).toBe(true)})
 it('requires adequate history for slow indicators',()=>{expect('error'in evaluateCandleStrategy([1,2,3],'ema-cross','rise')).toBe(true)})
 it('supports all twelve implemented strategy rules',()=>{const prices=Array.from({length:360},(_,i)=>100+Math.sin(i/5)*3+i*.015);const rules=['ema-cross','rsi-reversal','breakout','candle-streak','sma-cross','macd-cross','bollinger-reversal','stochastic-reversal','atr-breakout','inside-bar','engulfing','donchian-midline'] as const;for(const rule of rules){const result=evaluateCandleStrategy(prices,rule,'rise',3);expect('error'in result,rule).toBe(false)}})
 it('does not stitch indicator history across a fully invalid candle window',()=>{const before=Array.from({length:90},(_,i)=>100+i*.1),after=Array.from({length:30},(_,i)=>120+i*.1);const result=evaluateCandleStrategy([...before,0,0,0,...after],'ema-cross','rise');expect('error'in result).toBe(true);if('error'in result)expect(result.error).toContain('10 candles')})
 it('refuses to evaluate when the latest candle window is entirely invalid',()=>{const result=evaluateCandleStrategy([...Array.from({length:30},(_,i)=>100+i),0,0,0],'candle-streak','rise');expect('error'in result).toBe(true);if('error'in result)expect(result.error).toContain('latest market observations')})
 it('rejects a sample containing no valid positive prices',()=>{expect('error'in evaluateCandleStrategy([0,Number.NaN,-1],'rsi-reversal','rise')).toBe(true)})
})
