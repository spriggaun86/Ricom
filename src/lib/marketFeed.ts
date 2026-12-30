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

export type MarketSymbol = { symbol: string; display_name: string; market: string; submarket: string; decimals: number }

// Deriv's current API sends underlying_symbol, underlying_symbol_name and pip_size
// (the legacy names were symbol, display_name and pip). Both are accepted.
export function normalizeSymbols(items: unknown): MarketSymbol[] {
  if (!Array.isArray(items)) return []
  return items.flatMap((item) => {
    if (!item || typeof item !== 'object') return []
    const row = item as Record<string, unknown>
    const symbol = row.underlying_symbol ?? row.symbol
    if (typeof symbol !== 'string' || !symbol) return []
    const name = row.underlying_symbol_name ?? row.display_name
    const pip = Number(row.pip_size ?? row.pip)
    // A pip size of 0.01 means two decimal places.
    const decimals = Number.isFinite(pip) && pip > 0 && pip < 1 ? Math.min(8, Math.round(-Math.log10(pip))) : 2
    return [{ symbol, display_name: typeof name === 'string' && name ? name : symbol, market: String(row.market ?? ''), submarket: String(row.submarket ?? ''), decimals }]
  })
}
