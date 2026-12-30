import { describe, expect, it } from 'vitest'
import { STALE_AFTER_MS, appendTick, isQuoteFresh, mergeHistory, normalizeTicks, parseTick, type Tick } from './marketFeed'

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

const t = (epoch: number, quote: number): Tick => ({ epoch, quote })

describe('appendTick', () => {
  it('appends a newer tick', () => {
    expect(appendTick([t(1, 10)], t(2, 11))).toEqual([t(1, 10), t(2, 11)])
  })
  it('starts a buffer from empty', () => {
    expect(appendTick([], t(5, 1))).toEqual([t(5, 1)])
  })
  it('rejects an exact duplicate and returns the same array', () => {
    const buffer = [t(1, 10), t(2, 11)]
    expect(appendTick(buffer, t(2, 11))).toBe(buffer)
  })
  it('rejects an out-of-order tick and returns the same array', () => {
    const buffer = [t(1, 10), t(5, 11)]
    expect(appendTick(buffer, t(3, 12))).toBe(buffer)
  })
  it('keeps a second quote within the same second when the price differs', () => {
    expect(appendTick([t(2, 11)], t(2, 11.5))).toEqual([t(2, 11), t(2, 11.5)])
  })
  it('keeps only the newest entries up to the cap', () => {
    expect(appendTick([t(1, 1), t(2, 2)], t(3, 3), 2)).toEqual([t(2, 2), t(3, 3)])
  })
  it('does not mutate its input', () => {
    const buffer = [t(1, 10)]
    appendTick(buffer, t(2, 11))
    expect(buffer).toEqual([t(1, 10)])
  })
})

describe('normalizeTicks', () => {
  it('drops duplicates and out-of-order entries but keeps the rest in order', () => {
    expect(normalizeTicks([t(1, 1), t(1, 1), t(3, 3), t(2, 2), t(4, 4)])).toEqual([t(1, 1), t(3, 3), t(4, 4)])
  })
  it('caps to the newest entries', () => {
    expect(normalizeTicks([t(1, 1), t(2, 2), t(3, 3)], 2)).toEqual([t(2, 2), t(3, 3)])
  })
})

describe('mergeHistory', () => {
  it('keeps live ticks that are newer than the history', () => {
    expect(mergeHistory([t(1, 1), t(2, 2)], [t(3, 3)])).toEqual([t(1, 1), t(2, 2), t(3, 3)])
  })
  it('never lets a late history reply move the latest quote backwards', () => {
    const merged = mergeHistory([t(1, 1), t(2, 2)], [t(2, 2), t(3, 3), t(4, 4)])
    expect(merged[merged.length - 1]).toEqual(t(4, 4))
    expect(merged).toEqual([t(1, 1), t(2, 2), t(3, 3), t(4, 4)])
  })
  it('replaces stale buffered ticks after a reconnect instead of joining across the gap', () => {
    const stale = [t(100, 1), t(101, 2)]
    expect(mergeHistory([t(9000, 5), t(9001, 6)], stale)).toEqual([t(9000, 5), t(9001, 6)])
  })
  it('falls back to the live ticks when the history is empty or invalid', () => {
    expect(mergeHistory([], [t(5, 1), t(6, 2)])).toEqual([t(5, 1), t(6, 2)])
  })
})
