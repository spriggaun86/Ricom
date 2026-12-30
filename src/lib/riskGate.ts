export type TradingMode = 'demo' | 'live'

export type RiskGateInput = {
  mode: TradingMode
  accountVerified: boolean
  demoExecutionEnabled: boolean
  emergencyStop: boolean
  tradingEnabled: boolean
  marketConnected: boolean
  equity: number
  stake: number
  maxStake: number
  maxStakePercent: number
  openContractCount: number
  maxOpenContracts: number
  dailyLoss: number
  dailyLossLimit: number
  consecutiveLosses: number
  maxConsecutiveLosses: number
  quoteAgeMs: number
  maxQuoteAgeMs: number
}

export type RiskGateResult = {
  allowed: boolean
  reasons: string[]
}

/**
 * Pure, fail-closed preflight policy for the future server-side order gateway.
 * This function does not place orders and must be enforced by a trusted server,
 * never solely by the browser. Live execution is intentionally hard-disabled.
 */
export function evaluateOrderRisk(input: RiskGateInput): RiskGateResult {
  const reasons: string[] = []
  const booleanFields: (keyof RiskGateInput)[] = [
    'accountVerified', 'demoExecutionEnabled', 'emergencyStop',
    'tradingEnabled', 'marketConnected',
  ]
  for (const field of booleanFields) {
    if (typeof input[field] !== 'boolean') reasons.push(`invalid_${field}`)
  }

  const numericFields: (keyof RiskGateInput)[] = [
    'equity', 'stake', 'maxStake', 'maxStakePercent',
    'openContractCount', 'maxOpenContracts', 'dailyLoss',
    'dailyLossLimit', 'consecutiveLosses', 'maxConsecutiveLosses',
    'quoteAgeMs', 'maxQuoteAgeMs',
  ]

  for (const field of numericFields) {
    const value = input[field]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      reasons.push(`invalid_${field}`)
    }
  }

  for (const field of ['openContractCount', 'maxOpenContracts', 'consecutiveLosses', 'maxConsecutiveLosses'] as const) {
    const value = input[field]
    if (typeof value === 'number' && Number.isFinite(value) && !Number.isInteger(value)) {
      reasons.push(`invalid_${field}`)
    }
  }

  if (input.mode !== 'demo' && input.mode !== 'live') reasons.push('invalid_mode')
  if (input.mode === 'live') reasons.push('live_execution_not_implemented')
  if (!input.accountVerified) reasons.push('account_not_verified')
  if (input.mode === 'demo' && !input.demoExecutionEnabled) reasons.push('demo_execution_disabled')
  if (input.emergencyStop) reasons.push('emergency_stop_active')
  if (!input.tradingEnabled) reasons.push('trading_disabled')
  if (!input.marketConnected) reasons.push('market_disconnected')

  if (Number.isFinite(input.equity) && input.equity <= 0) reasons.push('no_available_equity')
  if (Number.isFinite(input.stake) && input.stake <= 0) reasons.push('stake_must_be_positive')
  if (Number.isFinite(input.maxStake) && Number.isFinite(input.stake) && input.stake > input.maxStake) {
    reasons.push('stake_exceeds_absolute_limit')
  }
  if (Number.isFinite(input.maxStakePercent) && input.maxStakePercent > 100) reasons.push('invalid_max_stake_percent')
  if (Number.isFinite(input.equity) && Number.isFinite(input.stake) && Number.isFinite(input.maxStakePercent)) {
    if (input.stake > input.equity * input.maxStakePercent / 100) reasons.push('stake_exceeds_equity_limit')
  }
  if (Number.isFinite(input.openContractCount) && Number.isFinite(input.maxOpenContracts) &&
      input.openContractCount >= input.maxOpenContracts) reasons.push('open_contract_limit_reached')
  if (Number.isFinite(input.dailyLoss) && Number.isFinite(input.dailyLossLimit) &&
      input.dailyLoss >= input.dailyLossLimit) reasons.push('daily_loss_limit_reached')
  if (Number.isFinite(input.consecutiveLosses) && Number.isFinite(input.maxConsecutiveLosses) &&
      input.consecutiveLosses >= input.maxConsecutiveLosses) reasons.push('consecutive_loss_limit_reached')
  if (Number.isFinite(input.quoteAgeMs) && Number.isFinite(input.maxQuoteAgeMs) &&
      input.quoteAgeMs > input.maxQuoteAgeMs) reasons.push('quote_stale')

  return { allowed: reasons.length === 0, reasons }
}
