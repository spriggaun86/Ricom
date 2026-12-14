export type DerivOAuthScope = 'account_manage' | 'trade' | 'application_read' | 'payment'

export type DerivPkcePair = {
  verifier: string
  challenge: string
  state: string
}

export type DerivOAuthCallback =
  | { ok: true; code: string }
  | { ok: false; reason: 'provider_denied' | 'missing_code' | 'state_mismatch' }

const AUTHORIZATION_ENDPOINT = 'https://auth.deriv.com/oauth2/auth'

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

/** Creates fresh PKCE and CSRF values for one Deriv OAuth attempt. */
export async function createDerivPkcePair(): Promise<DerivPkcePair> {
  const verifier = base64UrlEncode(randomBytes(64))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const challenge = base64UrlEncode(new Uint8Array(digest))
  const state = Array.from(randomBytes(32), byte => byte.toString(16).padStart(2, '0')).join('')
  return { verifier, challenge, state }
}

/** Builds the Deriv authorization URL. Token exchange must happen on a trusted backend. */
export function buildDerivAuthorizationUrl(input: {
  clientId: string
  redirectUri: string
  state: string
  challenge: string
  scopes?: DerivOAuthScope[]
}): string {
  const clientId = input.clientId.trim()
  const redirectUri = input.redirectUri.trim()
  if (!clientId || !redirectUri || !input.state || !input.challenge) {
    throw new Error('Deriv OAuth configuration is incomplete')
  }

  const scopes = [...new Set(input.scopes ?? ['account_manage', 'trade'])]
  if (scopes.length === 0) throw new Error('At least one Deriv OAuth scope is required')

  const url = new URL(AUTHORIZATION_ENDPOINT)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('scope', scopes.join(' '))
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', input.challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  return url.toString()
}

/** Validates the callback before a one-time code is sent to the backend. */
export function parseDerivOAuthCallback(url: string, expectedState: string): DerivOAuthCallback {
  let callback: URL
  try {
    callback = new URL(url)
  } catch {
    return { ok: false, reason: 'missing_code' }
  }

  if (callback.searchParams.has('error')) return { ok: false, reason: 'provider_denied' }

  const code = callback.searchParams.get('code')
  const state = callback.searchParams.get('state')
  if (!code) return { ok: false, reason: 'missing_code' }
  if (!state || !expectedState || state.length !== expectedState.length) {
    return { ok: false, reason: 'state_mismatch' }
  }

  // Constant-time comparison avoids leaking the first differing character.
  let difference = 0
  for (let index = 0; index < state.length; index += 1) {
    difference |= state.charCodeAt(index) ^ expectedState.charCodeAt(index)
  }
  if (difference !== 0) return { ok: false, reason: 'state_mismatch' }

  return { ok: true, code }
}
