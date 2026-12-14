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
