import { describe, expect, it } from 'vitest'
import { PAPER_START, closePaperPosition, sanitizePaperWallet, type PaperWallet, openPaperPosition, PAPER_LIMITS, type PaperPosition } from './paperWallet'

const position={id:'p1',side:'long',symbol:'1HZ100V',marketName:'Volatility 100',amount:100,units:10,entry:10,stopLoss:9.8,takeProfit:10.4,openedAt:'2026-12-10T10:00:00.000Z'}
describe('paper wallet persistence validation',()=>{
 it('restores a valid wallet without changing reserved cash',()=>{
  const wallet=sanitizePaperWallet({cash:9900,positions:[position],history:[],realized:0})
  expect(wallet.cash).toBe(9900)
  expect(wallet.positions).toHaveLength(1)
 })
 it('rejects malformed position amounts, units, prices and symbols',()=>{
  const wallet=sanitizePaperWallet({cash:9900,positions:[{...position,amount:NaN},{...position,id:'p2',units:-1},{...position,id:'p3',entry:0},{...position,id:'p4',symbol:'bad symbol'}],history:[],realized:0})
  expect(wallet.positions).toHaveLength(0)
  expect(wallet.cash).toBe(PAPER_START)
 })
 it('resets an inconsistent or negative wallet instead of restoring corrupt accounting',()=>{
  expect(sanitizePaperWallet({cash:-500,positions:[position],history:[],realized:0})).toEqual({cash:PAPER_START,positions:[],history:[],realized:0})
  expect(sanitizePaperWallet({cash:10000,positions:[position],history:[],realized:0})).toEqual({cash:PAPER_START,positions:[],history:[],realized:0})
 })
 it('returns reserved stake plus P/L exactly once when closing',()=>{
  const wallet:PaperWallet={cash:9900,positions:[{...position,side:'long'}],history:[],realized:0}
  const closed=closePaperPosition(wallet,'p1',11,'2026-12-10T10:01:00.000Z')
  expect(closed.cash).toBe(10010)
  expect(closed.realized).toBe(10)
  expect(closed.positions).toHaveLength(0)
  expect(closed.history).toHaveLength(1)
  expect(closePaperPosition(closed,'p1',11,'2026-12-10T10:02:00.000Z')).toBe(closed)
 })
 it('caps a short paper loss at the reserved stake',()=>{
  const short={...position,side:'short' as const,stopLoss:10.2,takeProfit:9.6}
  const wallet:PaperWallet={cash:9900,positions:[short],history:[],realized:0}
  const closed=closePaperPosition(wallet,'p1',100,'2026-12-10T10:01:00.000Z')
  expect(closed.cash).toBe(9900)
  expect(closed.realized).toBe(-100)
 })
 it('keeps accounting consistent after a realized loss',()=>{
  const wallet=sanitizePaperWallet({cash:9990,positions:[],history:[],realized:-10})
  expect(wallet.cash).toBe(9990)
 })
})


describe('openPaperPosition',()=>{
 const wallet=():PaperWallet=>({cash:PAPER_START,positions:[],history:[],realized:0})
 const order=(over:Partial<PaperPosition>={}):PaperPosition=>({id:'o1',side:'long',symbol:'1HZ100V',marketName:'Volatility 100 (1s)',amount:5,units:0.05,entry:100,stopLoss:98,takeProfit:104,openedAt:'2026-12-14T10:00:00.000Z',...over})
 it('opens a valid order, reserving the stake once',()=>{
  const r=openPaperPosition(wallet(),order(),0)
  expect(r.ok).toBe(true)
  if(r.ok){expect(r.wallet.cash).toBe(PAPER_START-5);expect(r.wallet.positions.length).toBe(1)}
 })
 it('does not mutate the wallet it is given',()=>{
  const w=wallet();openPaperPosition(w,order(),0)
  expect(w.cash).toBe(PAPER_START);expect(w.positions.length).toBe(0)
 })
 it('rejects a second position, including when replayed against an already-updated wallet',()=>{
  const first=openPaperPosition(wallet(),order(),0)
  if(!first.ok)throw new Error('setup failed')
  expect(openPaperPosition(first.wallet,order({id:'o2'}),0)).toEqual({ok:false,reason:'position_limit'})
 })
 it('rejects once the session loss limit is reached, counting open P/L',()=>{
  expect(openPaperPosition({...wallet(),realized:-25},order(),0)).toEqual({ok:false,reason:'loss_limit'})
  expect(openPaperPosition({...wallet(),realized:-20},order(),-5)).toEqual({ok:false,reason:'loss_limit'})
  expect(openPaperPosition({...wallet(),realized:-20},order(),-4.99).ok).toBe(true)
 })
 it('fails closed when open P/L is not a finite number',()=>{
  expect(openPaperPosition(wallet(),order(),Number.NaN)).toEqual({ok:false,reason:'loss_limit'})
 })
 it('rejects stakes above the per-position limit',()=>{
  expect(openPaperPosition(wallet(),order({amount:10.01,units:0.1001}),0)).toEqual({ok:false,reason:'stake_limit'})
  expect(openPaperPosition(wallet(),order({amount:10,units:0.1}),0).ok).toBe(true)
 })
 it('rejects zero, negative and non-finite amounts',()=>{
  for(const amount of [0,-1,Number.NaN,Number.POSITIVE_INFINITY])
   expect(openPaperPosition(wallet(),order({amount}),0)).toEqual({ok:false,reason:'invalid_amount'})
 })
 it('rejects an order larger than available cash',()=>{
  expect(openPaperPosition({...wallet(),cash:3},order(),0)).toEqual({ok:false,reason:'insufficient_cash'})
 })
 it('rejects inconsistent or unsafe orders',()=>{
  expect(openPaperPosition(wallet(),order({units:5}),0)).toEqual({ok:false,reason:'invalid_position'})
  expect(openPaperPosition(wallet(),order({stopLoss:101}),0)).toEqual({ok:false,reason:'invalid_position'})
  expect(openPaperPosition(wallet(),order({side:'short'}),0)).toEqual({ok:false,reason:'invalid_position'})
  expect(openPaperPosition(wallet(),order({symbol:'bad symbol!'}),0)).toEqual({ok:false,reason:'invalid_position'})
 })
 it('rejects an order id that was already used by a closed trade',()=>{
  const w:PaperWallet={...wallet(),history:[{...order(),exit:101,pnl:0.05,closedAt:'2026-12-14T10:05:00.000Z'}]}
  expect(openPaperPosition(w,order(),0)).toEqual({ok:false,reason:'duplicate_id'})
 })
 it('exposes the documented limits',()=>{
  expect(PAPER_LIMITS.maxStake).toBe(10);expect(PAPER_LIMITS.maxOpenPositions).toBe(1);expect(PAPER_LIMITS.sessionLossLimit).toBe(25)
 })
})
