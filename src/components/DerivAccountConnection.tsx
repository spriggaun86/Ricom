import { useEffect, useRef, useState } from 'react'
import { Activity, CheckCircle2, ExternalLink, Link2, RefreshCw, ShieldCheck, Wallet } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { beginDerivOAuth, consumeDerivOAuthCallback } from '../lib/derivOAuth'

type DerivAccount = {
  account_id: string
  loginid: string | null
  currency: string | null
  account_type: string | null
  balance: number | null
}
async function readableFunctionError(error: unknown, fallback: string): Promise<string> {
  if (!error || typeof error !== 'object') return fallback
  const value = error as { message?: string; context?: unknown }
  const context = value.context
  if (context && typeof context === 'object' && 'clone' in context && typeof (context as Response).clone === 'function') {
    try {
      const payload = await (context as Response).clone().json() as { error?: unknown; message?: unknown }
      if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error
      if (typeof payload?.message === 'string' && payload.message.trim()) return payload.message
    } catch { /* use the transport message below */ }
  }
  return typeof value.message === 'string' && value.message.trim() ? value.message : fallback
}

type ConnectionStatus = {
  connected: boolean
  expired?: boolean
  accounts?: DerivAccount[]
  tokenExpiresAt?: string | null
  accountsLastCheckedAt?: string | null
  accountListingEnabled?: boolean
  tradeScopeRequested?: boolean
  scopeMissing?: boolean
  tradingEnabled?: false
}

export default function DerivAccountConnection({ userId }: { userId: string | null }) {
  const [status, setStatus] = useState<ConnectionStatus>({ connected: false, accounts: [] })
  const [loading, setLoading] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [message, setMessage] = useState('')
  const [configError, setConfigError] = useState('')
  const callbackHandled = useRef(false)

  const loadStatus = async () => {
    if (!supabase || !userId) {
      setStatus({ connected: false, accounts: [] })
      return
    }
    setLoading(true)
    try {
      const { data, error } = await supabase.functions.invoke('deriv-oauth-status', { body: {} })
      if (error) throw new Error(await readableFunctionError(error, 'Could not load Deriv connection.'))
      if (data?.error) throw new Error(data.error)
      setStatus({
        connected: data?.connected === true,
        expired: data?.expired === true,
        accounts: Array.isArray(data?.accounts) ? data.accounts : [],
        tokenExpiresAt: typeof data?.tokenExpiresAt === 'string' ? data.tokenExpiresAt : null,
        accountsLastCheckedAt: typeof data?.accountsLastCheckedAt === 'string' ? data.accountsLastCheckedAt : null,
        accountListingEnabled: data?.accountListingEnabled === true,
        tradeScopeRequested: data?.tradeScopeRequested === true,
        scopeMissing: data?.scopeMissing === true,
        tradingEnabled: false,
      })
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not load Deriv connection.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    const sync = () => { if (active) void loadStatus() }
    sync()
    const interval = window.setInterval(sync, 30000)
    return () => { active = false; window.clearInterval(interval) }
  }, [userId])

  useEffect(() => {
    if (!userId || !supabase) return
    let active = true
    void supabase.functions.invoke('deriv-oauth-config', { body: {} }).then(async ({ data, error }) => {
      if (!active) return
      if (error || data?.error || typeof data?.clientId !== 'string' || typeof data?.redirectUri !== 'string') {
        setConfigError(data?.error || (error ? await readableFunctionError(error, 'Deriv authorization settings could not be loaded.') : 'Deriv authorization settings could not be loaded.'))
      } else {
        setConfigError('')
      }
    }).catch(error => {
      if (active) setConfigError(error instanceof Error ? error.message : 'Deriv authorization settings could not be loaded.')
    })
    return () => { active = false }
  }, [userId])

  useEffect(() => {
    if (!userId || !supabase || callbackHandled.current) return
    const query = new URLSearchParams(window.location.search)
    if (!query.has('code') && !query.has('error')) return
    callbackHandled.current = true
    const callback = consumeDerivOAuthCallback(window.location.href)
    window.history.replaceState({}, document.title, window.location.pathname)
    if (!callback.ok) {
      const reasons: Record<string, string> = {
        no_pending_attempt: 'No pending Deriv connection was found. Start again from Settings.',
        expired: 'The Deriv authorization attempt expired. Start again.',
        provider_denied: 'Deriv authorization was cancelled or denied.',
        missing_code: 'Deriv did not return an authorization code.',
        state_mismatch: 'The Deriv callback could not be verified. Start again.',
        invalid_session: 'The saved Deriv authorization attempt is invalid. Start again.',
      }
      setMessage(reasons[callback.reason] || 'Deriv authorization failed. Start again.')
      return
    }

    let active = true
    setConnecting(true)
    setMessage('Finishing secure Deriv account connection…')
    void supabase.functions.invoke('deriv-oauth-exchange', {
      body: { code: callback.code, codeVerifier: callback.verifier, state: callback.state },
    }).then(async ({ data, error }) => {
      if (!active) return
      if (error) throw new Error(await readableFunctionError(error, 'Deriv connection failed.'))
      if (data?.error) throw new Error(data.error)
      setStatus({
        connected: data?.connected === true,
        accounts: Array.isArray(data?.accounts) ? data.accounts : [],
        tokenExpiresAt: typeof data?.tokenExpiresAt === 'string' ? data.tokenExpiresAt : null,
        accountsLastCheckedAt: typeof data?.accountsLastCheckedAt === 'string' ? data.accountsLastCheckedAt : null,
        accountListingEnabled: data?.accountListingEnabled === true,
        tradeScopeRequested: data?.tradeScopeRequested === true,
        scopeMissing: data?.scopeMissing === true,
        tradingEnabled: false,
      })
      setMessage(typeof data?.message === 'string' ? data.message : 'Deriv account connected securely.')
      if (data?.connected === true) void loadStatus()
    }).catch(error => {
      if (active) setMessage(error instanceof Error ? error.message : 'Deriv connection failed. Start again.')
    }).finally(() => { if (active) setConnecting(false) })
    return () => { active = false }
  }, [userId])

  const connect = async () => {
    if (!supabase || !userId) {
      setMessage('Sign in to Ricom before connecting a Deriv account.')
      return
    }
    setConnecting(true)
    setMessage('')
    try {
      const { data: config, error: configFetchError } = await supabase.functions.invoke('deriv-oauth-config', { body: {} })
      if (configFetchError || config?.error || typeof config?.clientId !== 'string' || typeof config?.redirectUri !== 'string') {
        throw new Error(config?.error || (configFetchError ? await readableFunctionError(configFetchError, configError || 'Deriv authorization settings could not be loaded.') : configError) || 'Deriv authorization settings could not be loaded.')
      }
      const authorizationUrl = await beginDerivOAuth({
        clientId: config.clientId,
        redirectUri: config.redirectUri,
        scopes: ['trade'],
      })
      const state = new URL(authorizationUrl).searchParams.get('state')
      if (!state) throw new Error('Ricom could not create a secure Deriv authorization state.')
      const { data, error } = await supabase.functions.invoke('deriv-oauth-start', { body: { state } })
      if (error) throw new Error(await readableFunctionError(error, 'Ricom could not register the secure connection attempt.'))
      if (data?.error || data?.registered !== true) {
        throw new Error(data?.error || 'Ricom could not register the secure connection attempt.')
      }
      window.location.assign(authorizationUrl)
    } catch (error) {
      setConnecting(false)
      setMessage(error instanceof Error ? error.message : 'Could not start the Deriv connection.')
    }
  }

  return (
    <section className="panel payment-panel deriv-connection-panel">
      <div className="panel-heading">
        <div><div className="panel-kicker">AUTHENTICATED BROKER LINK</div><h2>Connect your Deriv account</h2></div>
        <span className={status.connected ? 'billing-status active' : 'billing-status'}>
          {loading ? 'CHECKING' : connecting ? 'CONNECTING' : status.connected ? 'AUTHORIZED' : status.expired ? 'EXPIRED' : 'NOT CONNECTED'}
        </span>
      </div>
      <p className="billing-footnote">Authorize Ricom through Deriv. Your access token is exchanged and encrypted on the server; it is never stored in browser storage or returned to this page.</p>
      {!userId && <div className="deriv-connect-notice"><ShieldCheck size={17}/> Sign in to Ricom to connect a Deriv account.</div>}
      {userId && configError && <div className="deriv-connect-notice"><Activity size={17}/> {configError}</div>}
      {status.connected && <div className="deriv-connected-banner"><CheckCircle2 size={17}/><span>Deriv authorization is stored securely. Account access is shown below; order execution remains disabled until commercial trading safeguards are verified.</span></div>}
      {status.connected && status.scopeMissing && <div className="deriv-connect-notice"><ShieldCheck size={17}/> Your current Deriv authorization does not include trade permission. Reconnect and approve the trade scope to list your own accounts. Reconnecting does not place orders.</div>}
      {!!status.accounts?.length && <div className="deriv-account-list">
        {status.accounts.map(account => <div className="deriv-account-card" key={account.account_id}>
          <div className="deriv-account-icon"><Wallet size={18}/></div>
          <div className="deriv-account-info"><strong>{account.loginid || account.account_id}</strong><small>{account.account_type || 'Deriv account'} · {account.currency || 'Currency unavailable'}</small></div>
          <div className="deriv-account-balance"><strong>{account.balance === null ? '—' : account.balance.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + (account.currency || '')}</strong><small>Last reported balance</small></div>
        </div>)}
      </div>}
      {status.accountsLastCheckedAt && <div className="settings-row"><span>Account data last checked</span><strong>{new Date(status.accountsLastCheckedAt).toLocaleString()}</strong></div>}
      {status.connected && status.tokenExpiresAt && <div className="settings-row"><span>Authorization expires</span><strong>{new Date(status.tokenExpiresAt).toLocaleString()}</strong></div>}
      <div className="deriv-connect-actions">
        <button className="button button-primary" onClick={() => void connect()} disabled={!userId || connecting}>
          <Link2 size={15}/>{connecting ? 'Connecting…' : status.connected ? 'Reconnect Deriv' : 'Connect Deriv'}
        </button>
        <button className="button button-secondary" onClick={() => void loadStatus()} disabled={!userId || loading || connecting}>
          <RefreshCw size={14}/> Refresh status
        </button>
        <a className="text-action deriv-provider-link" href="https://deriv.com" target="_blank" rel="noreferrer">Deriv <ExternalLink size={13}/></a>
      </div>
      {message && <div className="run-message deriv-connect-message" role="status" aria-live="polite"><span className="message-dot"/>{message}</div>}
      <div className="deriv-safety-note"><ShieldCheck size={15}/><span>Each customer authorizes their own Deriv account. Credentials remain encrypted and server-side. Account listing is enabled with consent; automated order execution remains disabled until its separate safeguards are verified.</span></div>
    </section>
  )
}
