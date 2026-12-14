import { describe, expect, it } from 'vitest'
import { evaluateOrderRisk, type RiskGateInput } from './riskGate'

const safeDemo: RiskGateInput = {
  mode: 'demo',
  accountVerified: true,
  demoExecutionEnabled: true,
  emergencyStop: false,
  tradingEnabled: true,
  marketConnected: true,
  equity: 10000,
  stake: 5,
  maxStake: 25,
  maxStakePercent: 1,
  openContractCount: 0,
  maxOpenContracts: 3,
  dailyLoss: 0,
  dailyLossLimit: 50,
  consecutiveLosses: 0,
  maxConsecutiveLosses: 4,
  quoteAgeMs: 100,
  maxQuoteAgeMs: 1500,
}

describe('evaluateOrderRisk', () => {
  it('allows a verified demo preflight inside every configured limit', () => {
    expect(evaluateOrderRisk(safeDemo)).toEqual({ allowed: true, reasons: [] })
  })

  it('hard-blocks live mode even when every other flag is permissive', () => {
    const result = evaluateOrderRisk({ ...safeDemo, mode: 'live' })
    expect(result.allowed).toBe(false)
    expect(result.reasons).toContain('live_execution_not_implemented')
  })

  it('fails closed when demo execution is not enabled or account is unverified', () => {
    const result = evaluateOrderRisk({ ...safeDemo, demoExecutionEnabled: false, accountVerified: false })
    expect(result.allowed).toBe(false)
    expect(result.reasons).toEqual(expect.arrayContaining(['demo_execution_disabled', 'account_not_verified']))
  })

  it('blocks emergency stop, disabled trading and disconnected market', () => {
    const result = evaluateOrderRisk({
      ...safeDemo, emergencyStop: true, tradingEnabled: false, marketConnected: false,
    })
    expect(result.reasons).toEqual(expect.arrayContaining([
      'emergency_stop_active', 'trading_disabled', 'market_disconnected',
    ]))
  })

  it('enforces both absolute and equity-relative stake caps', () => {
    const result = evaluateOrderRisk({ ...safeDemo, stake: 150, maxStake: 100, maxStakePercent: 1 })
    expect(result.reasons).toEqual(expect.arrayContaining([
      'stake_exceeds_absolute_limit', 'stake_exceeds_equity_limit',
    ]))
  })

  it('blocks at the open-contract, daily-loss and consecutive-loss boundaries', () => {
    const result = evaluateOrderRisk({
      ...safeDemo, openContractCount: 3, dailyLoss: 50, consecutiveLosses: 4,
    })
    expect(result.reasons).toEqual(expect.arrayContaining([
      'open_contract_limit_reached', 'daily_loss_limit_reached', 'consecutive_loss_limit_reached',
    ]))
  })

  it('rejects stale quotes and malformed numeric values', () => {
    const result = evaluateOrderRisk({ ...safeDemo, quoteAgeMs: 1501, stake: Number.NaN })
    expect(result.reasons).toEqual(expect.arrayContaining(['quote_stale', 'invalid_stake']))
  })

  it('rejects negative, infinite and invalid percentage inputs', () => {
    const result = evaluateOrderRisk({
      ...safeDemo, equity: Number.POSITIVE_INFINITY, dailyLoss: -1, maxStakePercent: 101,
    })
    expect(result.reasons).toEqual(expect.arrayContaining([
      'invalid_equity', 'invalid_dailyLoss', 'invalid_max_stake_percent',
    ]))
  })

  it('fails closed when security flags are missing or are not actual booleans', () => {
    const malformed = {
      ...safeDemo,
      accountVerified: 'true',
      emergencyStop: 'false',
      tradingEnabled: 1,
    } as unknown as RiskGateInput
    const result = evaluateOrderRisk(malformed)
    expect(result.allowed).toBe(false)
    expect(result.reasons).toEqual(expect.arrayContaining([
      'invalid_accountVerified', 'invalid_emergencyStop', 'invalid_tradingEnabled',
    ]))
  })

  it('rejects fractional contract and consecutive-loss counters', () => {
    const result = evaluateOrderRisk({
      ...safeDemo, openContractCount: 0.5, maxOpenContracts: 3.2,
      consecutiveLosses: 1.5, maxConsecutiveLosses: 4.5,
    })
    expect(result.allowed).toBe(false)
    expect(result.reasons).toEqual(expect.arrayContaining([
      'invalid_openContractCount', 'invalid_maxOpenContracts',
      'invalid_consecutiveLosses', 'invalid_maxConsecutiveLosses',
    ]))
  })
})
