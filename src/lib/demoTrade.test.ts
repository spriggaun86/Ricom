import { describe, expect, it } from 'vitest'
import { isDemoSocketUrl, parseOrderRequest, pickDemoAccount, settledProfit } from '../../supabase/functions/_shared/demoTrade'

const order = { requestId: '123e4567-e89b-12d3-a456-426614174000', symbol: '1HZ100V', direction: 'rise', stake: 1, durationSeconds: 30 }
const account = { account_id: 'DOT90004580', account_type: 'demo', status: 'active', currency: 'USD', balance: 10000 }

describe('demo trade rules', () => {
  it('accepts a valid order', () => expect(parseOrderRequest(order)).toEqual(order))
  it.each([{ stake: 10.01 }, { stake: 0.1 }, { stake: 1.001 }, { stake: '1' }, { durationSeconds: 14 }, { durationSeconds: 301 }, { direction: 'up' }, { requestId: 'x' }])(
    'rejects %o', change => expect(parseOrderRequest({ ...order, ...change })).toHaveProperty('error'))
  it('never picks a real or inactive account', () => {
    expect(pickDemoAccount({ data: [{ ...account, account_type: 'real' }, { ...account, status: 'inactive' }] })).toBeNull()
    expect(pickDemoAccount({ data: [{ ...account, account_type: 'real' }, account] })?.accountId).toBe('DOT90004580')
  })
  it('only allows the Deriv demo socket', () => {
    expect(isDemoSocketUrl('wss://api.derivws.com/trading/v1/options/ws/demo?otp=a')).toBe(true)
    expect(isDemoSocketUrl('wss://api.derivws.com/trading/v1/options/ws/real?otp=a')).toBe(false)
    expect(isDemoSocketUrl('wss://evil.example/trading/v1/options/ws/demo')).toBe(false)
  })
  it('reads profit only after a contract is sold', () => {
    expect(settledProfit({ is_sold: 0, profit: 1 })).toBeNull()
    expect(settledProfit({ is_sold: 1, profit: '-1' })).toBe(-1)
  })
})
