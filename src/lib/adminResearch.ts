export type AdminResearchProfile = { name: string; fast: number; slow: number; horizon: number; description: string }
export type AdminResearchResult = AdminResearchProfile & {
  triggers: number
  resolved: number
  favorable: number
  rate: number | null
}

export const adminResearchProfiles: AdminResearchProfile[] = [
  { name: 'Owner test profile A', fast: 5, slow: 13, horizon: 3, description: 'Faster momentum response' },
  { name: 'Owner test profile B', fast: 9, slow: 21, horizon: 3, description: 'Baseline moving-average pair' },
  { name: 'Owner test profile C', fast: 12, slow: 30, horizon: 5, description: 'Slower trend confirmation' },
]

export function buildSyntheticResearchPrices(): number[] {
  return Array.from({ length: 720 }, (_, i) =>
    100 + i * 0.004 + Math.sin(i / 7) * 1.2 + Math.sin(i / 23) * 1.8 + Math.cos(i / 3.7) * 0.22
  )
}

export function evaluateAdminResearchProfile(prices: number[], profile: AdminResearchProfile): AdminResearchResult {
  if (!Array.isArray(prices) || !prices.every(price => Number.isFinite(price) && price > 0)) {
    throw new Error('Research prices must be finite positive numbers.')
  }
  if (!Number.isInteger(profile.fast) || !Number.isInteger(profile.slow) ||
      !Number.isInteger(profile.horizon) || profile.fast < 1 || profile.slow <= profile.fast ||
      profile.horizon < 1 || prices.length <= profile.slow + profile.horizon) {
    throw new Error('Research profile has invalid moving-average or horizon settings.')
  }
  const average = (end: number, length: number) => {
    const start = end - length + 1
    let total = 0
    for (let i = start; i <= end; i++) total += prices[i]
    return total / length
  }
  let triggers = 0, resolved = 0, favorable = 0
  for (let i = profile.slow - 1; i < prices.length - profile.horizon; i++) {
    const fastNow = average(i, profile.fast)
    const slowNow = average(i, profile.slow)
    const fastPrev = average(i - 1, profile.fast)
    const slowPrev = average(i - 1, profile.slow)
    const bullishCross = fastPrev <= slowPrev && fastNow > slowNow
    const bearishCross = fastPrev >= slowPrev && fastNow < slowNow
    if (!bullishCross && !bearishCross) continue
    triggers++
    const change = prices[i + profile.horizon] - prices[i]
    resolved++
    if ((bullishCross && change > 0) || (bearishCross && change < 0)) favorable++
  }
  return { ...profile, triggers, resolved, favorable, rate: resolved ? favorable / resolved * 100 : null }
}
