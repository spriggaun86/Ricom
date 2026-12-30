import { describe, expect, it } from 'vitest'
import { adminResearchProfiles, buildSyntheticResearchPrices, evaluateAdminResearchProfile } from './adminResearch'

describe('isolated admin research comparison', () => {
  it('creates a deterministic positive synthetic price series', () => {
    const first = buildSyntheticResearchPrices()
    const second = buildSyntheticResearchPrices()
    expect(first).toHaveLength(720)
    expect(first).toEqual(second)
    expect(first.every(value => Number.isFinite(value) && value > 0)).toBe(true)
  })

  it('evaluates all owner profiles against the same input path', () => {
    const prices = buildSyntheticResearchPrices()
    const results = adminResearchProfiles.map(profile => evaluateAdminResearchProfile(prices, profile))
    expect(results).toHaveLength(3)
    expect(results.every(result => result.resolved === result.triggers)).toBe(true)
    expect(results.every(result => result.favorable >= 0 && result.favorable <= result.resolved)).toBe(true)
    expect(results.every(result => result.rate === null || (result.rate >= 0 && result.rate <= 100))).toBe(true)
  })

  it('rejects malformed prices and invalid profile settings', () => {
    expect(() => evaluateAdminResearchProfile([1, 2, Number.NaN, 4], adminResearchProfiles[0])).toThrow('finite positive')
    expect(() => evaluateAdminResearchProfile(buildSyntheticResearchPrices(), {
      ...adminResearchProfiles[0], fast: 13, slow: 13,
    })).toThrow('invalid moving-average')
  })
})
