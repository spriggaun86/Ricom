import { describe, expect, it } from 'vitest'
import { STALE_AFTER_MS, isQuoteFresh, parseTick } from './marketFeed'

describe('parseTick', () => {
  it('accepts a valid quote and epoch, including numeric strings', () => {
    expect(parseTick(101.25, 1765700000)).toEqual({ quote: 101.25, epoch: 1765700000 })
    expect(parseTick('101.25', '1765700000')).toEqual({ quote: 101.25, epoch: 1765700000 })
  })
  it('rejects missing, zero, negative, non-finite and absurdly large values', () => {
    expect(parseTick(undefined, 1765700000)).toBeNull()
    expect(parseTick(null, 1765700000)).toBeNull()
    expect(parseTick(0, 1765700000)).toBeNull()
    expect(parseTick(-5, 1765700000)).toBeNull()
    expect(parseTick(Number.NaN, 1765700000)).toBeNull()
    expect(parseTick(Number.POSITIVE_INFINITY, 1765700000)).toBeNull()
    expect(parseTick(1e13, 1765700000)).toBeNull()
  })
  it('rejects an invalid epoch', () => {
    expect(parseTick(100, 0)).toBeNull()
    expect(parseTick(100, -1)).toBeNull()
    expect(parseTick(100, 'soon')).toBeNull()
    expect(parseTick(100, undefined)).toBeNull()
  })
})

describe('isQuoteFresh', () => {
  const now = 1_000_000
  it('is not fresh before any live tick has arrived', () => {
    expect(isQuoteFresh(null, now)).toBe(false)
  })
  it('is fresh up to and including the stale window', () => {
    expect(isQuoteFresh(now, now)).toBe(true)
    expect(isQuoteFresh(now - STALE_AFTER_MS, now)).toBe(true)
  })
  it('expires once the window has passed', () => {
    expect(isQuoteFresh(now - STALE_AFTER_MS - 1, now)).toBe(false)
  })
  it('treats a receive time in the future or a non-finite time as not fresh', () => {
    expect(isQuoteFresh(now + 5, now)).toBe(false)
    expect(isQuoteFresh(Number.NaN, now)).toBe(false)
    expect(isQuoteFresh(now, Number.NaN)).toBe(false)
  })
  it('honours a custom window', () => {
    expect(isQuoteFresh(now - 4000, now, 5000)).toBe(true)
    expect(isQuoteFresh(now - 6000, now, 5000)).toBe(false)
  })
})
