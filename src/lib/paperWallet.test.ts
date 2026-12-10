import { describe, expect, it } from 'vitest'
import { PAPER_START, closePaperPosition, sanitizePaperWallet, type PaperWallet } from './paperWallet'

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
