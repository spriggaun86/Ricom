// Guest (signed-out) data is kept in sessionStorage so it survives a refresh of the
// current tab, matching the README ("Guest tests stay in the current browser session").
// It is cleared when the tab is closed. Every read is validated: storage can be edited,
// corrupted or unavailable, so callers get an empty list rather than an exception.

export const GUEST_TESTS_KEY = 'ricom-guest-tests-v1'
export const GUEST_STRATEGIES_KEY = 'ricom-guest-strategies-v1'

export function loadGuestList<T>(key: string, normalize: (value: unknown) => T | null, max = 100): T[] {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const items: T[] = []
    for (const entry of parsed.slice(0, max)) {
      const item = normalize(entry)
      if (item) items.push(item)
    }
    return items
  } catch {
    return []
  }
}

// Returns false when the data could not be stored (quota exceeded, storage blocked).
export function saveGuestList<T>(key: string, items: T[], max = 100): boolean {
  try {
    if (!items.length) { sessionStorage.removeItem(key); return true }
    sessionStorage.setItem(key, JSON.stringify(items.slice(0, max)))
    return true
  } catch {
    return false
  }
}

export function clearGuestData() {
  try {
    sessionStorage.removeItem(GUEST_TESTS_KEY)
    sessionStorage.removeItem(GUEST_STRATEGIES_KEY)
  } catch { /* storage unavailable */ }
}
