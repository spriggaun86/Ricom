import { describe, expect, it } from 'vitest'
import {
  beginDerivOAuth,
  buildDerivAuthorizationUrl,
  consumeDerivOAuthCallback,
  createDerivPkcePair,
  parseDerivOAuthCallback,
} from './derivOAuth'

function memoryStorage(initial: string | null = null) {
  let value = initial
  return {
    getItem: (_key: string) => value,
    setItem: (_key: string, next: string) => { value = next },
    removeItem: (_key: string) => { value = null },
    peek: () => value,
  }
}

describe('Deriv OAuth PKCE foundation', () => {
  it('creates a fresh valid-length verifier, SHA-256 challenge and state', async () => {
    const first = await createDerivPkcePair()
    const second = await createDerivPkcePair()
    expect(first.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
    expect(first.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(first.state).toMatch(/^[a-f0-9]{64}$/)
    expect(first.verifier).not.toBe(second.verifier)
    expect(first.state).not.toBe(second.state)
  })

  it('builds a least-privilege authorization URL with PKCE and state', () => {
    const url = new URL(buildDerivAuthorizationUrl({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      state: 'csrf-state',
      challenge: 'pkce-challenge',
      scopes: ['account_manage', 'trade', 'trade'],
    }))
    expect(url.origin + url.pathname).toBe('https://auth.deriv.com/oauth2/auth')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('client_id')).toBe('ricom-client')
    expect(url.searchParams.get('redirect_uri')).toBe('https://ricom.example/callback')
    expect(url.searchParams.get('scope')).toBe('account_manage trade')
    expect(url.searchParams.get('state')).toBe('csrf-state')
    expect(url.searchParams.get('code_challenge')).toBe('pkce-challenge')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
  })

  it('defaults to account-management scope only', () => {
    const url = new URL(buildDerivAuthorizationUrl({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      state: 'csrf-state',
      challenge: 'pkce-challenge',
    }))
    expect(url.searchParams.get('scope')).toBe('account_manage')
  })

  it('requires complete OAuth configuration', () => {
    expect(() => buildDerivAuthorizationUrl({
      clientId: '', redirectUri: 'https://ricom.example/callback',
      state: 'state', challenge: 'challenge',
    })).toThrow('Deriv OAuth configuration is incomplete')
  })

  it('accepts a callback only when the returned state matches', () => {
    expect(parseDerivOAuthCallback(
      'https://ricom.example/callback?code=one-time-code&state=expected',
      'expected',
    )).toEqual({ ok: true, code: 'one-time-code' })
  })

  it('rejects mismatched state, missing code and provider denial', () => {
    expect(parseDerivOAuthCallback(
      'https://ricom.example/callback?code=one-time-code&state=attacker',
      'expected',
    )).toEqual({ ok: false, reason: 'state_mismatch' })
    expect(parseDerivOAuthCallback(
      'https://ricom.example/callback?state=expected',
      'expected',
    )).toEqual({ ok: false, reason: 'missing_code' })
    expect(parseDerivOAuthCallback(
      'https://ricom.example/callback?error=access_denied',
      'expected',
    )).toEqual({ ok: false, reason: 'provider_denied' })
  })

  it('stores the verifier only in tab storage and omits it from the authorization URL', async () => {
    const storage = memoryStorage()
    const authorizationUrl = await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      scopes: ['account_manage'],
      storage,
      now: 1_000,
    })
    const url = new URL(authorizationUrl)
    const pending = JSON.parse(storage.peek() || '{}') as { verifier: string; state: string; expiresAt: number }
    expect(url.searchParams.get('scope')).toBe('account_manage')
    expect(url.searchParams.get('code_challenge')).toBeTruthy()
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.has('code_verifier')).toBe(false)
    expect(pending.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/)
    expect(pending.state).toBe(url.searchParams.get('state'))
    expect(pending.expiresAt).toBe(601_000)
  })

  it('consumes a valid callback once and clears the pending attempt before reuse', async () => {
    const storage = memoryStorage()
    const authorizationUrl = await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      scopes: ['account_manage'],
      storage,
      now: 10_000,
    })
    const auth = new URL(authorizationUrl)
    const pending = JSON.parse(storage.peek() || '{}') as { verifier: string }
    const callback = `https://ricom.example/callback?code=single-use-code&state=${auth.searchParams.get('state')}`
    expect(consumeDerivOAuthCallback(callback, storage, 20_000)).toEqual({
      ok: true, code: 'single-use-code', verifier: pending.verifier,
      state: auth.searchParams.get('state'),
    })
    expect(storage.peek()).toBeNull()
    expect(consumeDerivOAuthCallback(callback, storage, 20_001)).toEqual({
      ok: false, reason: 'no_pending_attempt',
    })
  })

  it('rejects an attempt at the exact expiry instant', async () => {
    const storage = memoryStorage()
    const authorizationUrl = await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage,
      now: 1_000,
    })
    const state = new URL(authorizationUrl).searchParams.get('state')
    expect(consumeDerivOAuthCallback(
      `https://ricom.example/callback?code=code&state=${state}`,
      storage,
      601_000,
    )).toEqual({ ok: false, reason: 'expired' })
    expect(storage.peek()).toBeNull()
  })

  it('rejects malformed verifier or state and clears the attempt', () => {
    const malformed = [
      JSON.stringify({ verifier: 'short', state: 'a'.repeat(64), expiresAt: 999_999 }),
      JSON.stringify({ verifier: 'A'.repeat(64), state: 'not-hex'.repeat(8), expiresAt: 999_999 }),
      JSON.stringify({ verifier: 'A'.repeat(64), state: 'a'.repeat(64), expiresAt: 1.5 }),
    ]
    for (const value of malformed) {
      const storage = memoryStorage(value)
      expect(consumeDerivOAuthCallback(
        'https://ricom.example/callback?code=code&state=' + 'a'.repeat(64),
        storage,
        10,
      )).toEqual({ ok: false, reason: 'invalid_session' })
      expect(storage.peek()).toBeNull()
    }
  })

  it('clears attempts after a state mismatch or provider denial', async () => {
    const mismatchStorage = memoryStorage()
    await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage: mismatchStorage,
      now: 1_000,
    })
    expect(consumeDerivOAuthCallback(
      'https://ricom.example/callback?code=code&state=' + 'b'.repeat(64),
      mismatchStorage,
      2_000,
    )).toEqual({ ok: false, reason: 'state_mismatch' })
    expect(mismatchStorage.peek()).toBeNull()

    const deniedStorage = memoryStorage()
    await beginDerivOAuth({
      clientId: 'ricom-client',
      redirectUri: 'https://ricom.example/callback',
      storage: deniedStorage,
      now: 1_000,
    })
    expect(consumeDerivOAuthCallback(
      'https://ricom.example/callback?error=access_denied',
      deniedStorage,
      2_000,
    )).toEqual({ ok: false, reason: 'provider_denied' })
    expect(deniedStorage.peek()).toBeNull()
  })
})
