// Pure helpers for the live Deriv feed, kept separate from the component so they can be unit-tested.

// A quote counts as fresh only if a live subscribed tick arrived within this window.
export const STALE_AFTER_MS = 30000
export const MAX_QUOTE = 1e12

export type Tick = { epoch: number; quote: number }

// Accepts a tick only if both fields are finite, positive and within sane bounds.
export function parseTick(quote: unknown, epoch: unknown): Tick | null {
  const q = Number(quote)
  const e = Number(epoch)
  if (!Number.isFinite(q) || q <= 0 || q > MAX_QUOTE) return null
  if (!Number.isFinite(e) || e <= 0) return null
  return { quote: q, epoch: e }
}

// Freshness is judged by local receive time of the last live tick, so a wrong device clock cannot
// make every quote look stale (or make an old quote look fresh). Buffered history never counts.
export function isQuoteFresh(lastLiveAt: number | null, now: number, staleAfterMs = STALE_AFTER_MS): boolean {
  if (lastLiveAt === null || !Number.isFinite(lastLiveAt) || !Number.isFinite(now)) return false
  const age = now - lastLiveAt
  return age >= 0 && age <= staleAfterMs
}

// ---------------------------------------------------------------------------------------------
// Tick buffer: ordering, duplicates and history/live merging
// ---------------------------------------------------------------------------------------------

export const MAX_TICKS = 180

// A tick advances the buffer only if it is newer than the last one. The same epoch with a different
// quote is kept (feeds can quote more than once per second); an exact repeat or an older tick is rejected.
function advances(last: Tick | undefined, tick: Tick): boolean {
  return !last || tick.epoch > last.epoch || (tick.epoch === last.epoch && tick.quote !== last.quote)
}

// Returns the SAME array when the tick is rejected (duplicate or out of order), so callers can tell
// whether the feed actually moved forward and React can skip the update.
export function appendTick(ticks: readonly Tick[], tick: Tick, max = MAX_TICKS): Tick[] {
  if (!advances(ticks[ticks.length - 1], tick)) return ticks as Tick[]
  const next = [...ticks, tick]
  return next.length > max ? next.slice(next.length - max) : next
}

// Drops out-of-order ticks and exact repeats from a batch (for example a history response).
export function normalizeTicks(list: readonly Tick[], max = MAX_TICKS): Tick[] {
  const out: Tick[] = []
  for (const tick of list) if (advances(out[out.length - 1], tick)) out.push(tick)
  return out.length > max ? out.slice(out.length - max) : out
}

// Combines a history response with ticks already received live. The history replaces older buffered
// data, so a reconnect after a long outage never joins old ticks to new ones across the gap, and a
// history reply that arrives late can never push the latest quote back to an older tick.
export function mergeHistory(history: readonly Tick[], live: readonly Tick[], max = MAX_TICKS): Tick[] {
  const base = normalizeTicks(history, Number.POSITIVE_INFINITY)
  const lastEpoch = base.length ? base[base.length - 1].epoch : Number.NEGATIVE_INFINITY
  return normalizeTicks([...base, ...live.filter(tick => tick.epoch > lastEpoch)], max)
}
