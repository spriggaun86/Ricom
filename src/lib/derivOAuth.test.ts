import { describe, expect, it } from 'vitest'
import {
  buildDerivAuthorizationUrl,
  createDerivPkcePair,
  parseDerivOAuthCallback,
} from './derivOAuth'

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
})
