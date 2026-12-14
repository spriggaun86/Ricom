import { describe, expect, it } from 'vitest'
import { buildDerivProposalRequest, parseDerivProposal } from './derivProposal'

describe('Deriv proposal quote adapter', () => {
  it('builds the documented public stake-based CALL/PUT request', () => {
    expect(buildDerivProposalRequest('1HZ100V', 'rise', 2.5, 'usd', 300)).toEqual({
      proposal: 1, amount: 2.5, basis: 'stake', contract_type: 'CALL', currency: 'USD',
      duration: 300, duration_unit: 's', underlying_symbol: '1HZ100V', req_id: 2,
    })
    expect(buildDerivProposalRequest('R_100', 'fall', 1, 'EUR', 60)).toMatchObject({ contract_type: 'PUT' })
  })

  it('rejects invalid proposal inputs', () => {
    expect('error' in buildDerivProposalRequest('bad symbol', 'rise', 1, 'USD', 60)).toBe(true)
    expect('error' in buildDerivProposalRequest('R_100', 'rise', 0, 'USD', 60)).toBe(true)
    expect('error' in buildDerivProposalRequest('R_100', 'rise', 1, 'US D', 60)).toBe(true)
    expect('error' in buildDerivProposalRequest('R_100', 'rise', 1, 'USD', 0)).toBe(true)
  })

  it('derives net payout rate from the current total payout and stake quote', () => {
    const quote = parseDerivProposal({ msg_type: 'proposal', proposal: { ask_price: 2, payout: 3.6, date_expiry: 1760000300 } }, 'USD')
    expect('error' in quote).toBe(false)
    if (!('error' in quote)) {
      expect(quote.askPrice).toBe(2)
      expect(quote.payout).toBe(3.6)
      expect(quote.netPayoutRate).toBeCloseTo(0.8)
      expect(quote.expiryEpoch).toBe(1760000300)
      expect(quote.currency).toBe('USD')
    }
  })

  it('rejects malformed proposal responses and surfaces API errors', () => {
    expect('error' in parseDerivProposal({ msg_type: 'proposal', proposal: { ask_price: 0, payout: 2 } })).toBe(true)
    expect('error' in parseDerivProposal({ msg_type: 'proposal', proposal: { ask_price: 2, payout: 2 } })).toBe(true)
    expect(parseDerivProposal({ errors: [{ message: 'Market closed' }] })).toEqual({ error: 'Market closed' })
    expect(parseDerivProposal({ error: { message: 'Invalid duration' } })).toEqual({ error: 'Invalid duration' })
  })
})
