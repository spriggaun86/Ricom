import { describe, expect, it } from 'vitest'
import { beginDerivOAuth, consumeDerivOAuthCallback } from './derivOAuth'

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
    removeItem: (key: string) => { values.delete(key) },
    has: (key: string) => values.has(key),
  }
}

describe('Deriv OAuth pending session lifecycle', () => {
  it('stores a tab-scoped attempt and consumes it once after matching callback', async () => {
    const storage = memoryStorage()
    const url = new URL(await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage,
      now: 1000,
    }))
    const state = url.searchParams.get('state')!
    const result = consumeDerivOAuthCallback(
      `https://ricom.example/callback?code=one-time-code&state=${state}`,
      storage,
      2000,
    )

    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.code).toBe('one-time-code')
      expect(result.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
      expect(result.state).toBe(state)
    }
    expect(storage.has('ricom.deriv.oauth.pending.v1')).toBe(false)
    expect(consumeDerivOAuthCallback(
      `https://ricom.example/callback?code=again&state=${state}`,
      storage,
      3000,
    )).toEqual({ ok: false, reason: 'no_pending_attempt' })
  })

  it('clears and rejects expired attempts', async () => {
    const storage = memoryStorage()
    const url = new URL(await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage,
      now: 1000,
    }))
    expect(consumeDerivOAuthCallback(
      `https://ricom.example/callback?code=late&state=${url.searchParams.get('state')}`,
      storage,
      602000,
    )).toEqual({ ok: false, reason: 'expired' })
    expect(storage.has('ricom.deriv.oauth.pending.v1')).toBe(false)
  })

  it('clears attempts on state mismatch and provider denial', async () => {
    const storage = memoryStorage()
    await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage,
      now: 1000,
    })
    expect(consumeDerivOAuthCallback(
      'https://ricom.example/callback?code=intercepted&state=wrong',
      storage,
      2000,
    )).toEqual({ ok: false, reason: 'state_mismatch' })
    expect(storage.has('ricom.deriv.oauth.pending.v1')).toBe(false)
  })
})
