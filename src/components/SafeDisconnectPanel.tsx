import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Pause, Play, ShieldCheck, Wifi, WifiOff, XCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'

type ProtectionSession = {
  id: string
  mode: 'demo' | 'live'
  status: 'active' | 'safe_paused' | 'stopped'
  market_symbol: string
  max_stake: number
  max_session_loss: number
  max_open_positions: number
  heartbeat_interval_seconds: number
  heartbeat_at: string
  paused_at: string | null
  pause_reason: string | null
  created_at: string
}

export default function SafeDisconnectPanel({
  userId,
  marketSymbol,
  onBlockedChange,
}: {
  userId: string | null
  marketSymbol: string
  onBlockedChange: (blocked: boolean) => void
}) {
  const [record, setRecord] = useState<ProtectionSession | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const clientId = useRef(crypto.randomUUID())

  const refresh = useCallback(async () => {
    if (!supabase || !userId) return
    try {
      const { data, error: readError } = await supabase
        .from('ricom_protection_sessions')
        .select('id,mode,status,market_symbol,max_stake,max_session_loss,max_open_positions,heartbeat_interval_seconds,heartbeat_at,paused_at,pause_reason,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (readError) {
        // Fail closed: if the server state cannot be confirmed, do not leave a previously active state unblocked.
        setError(`Could not confirm protection status: ${readError.message}. New paper entries remain blocked.`)
        onBlockedChange(true)
        return
      }
      setRecord(data as ProtectionSession | null)
      setError('')
    } catch {
      setError('Could not reach Ricom protection services. New paper entries remain blocked.')
      onBlockedChange(true)
    }
  }, [userId, onBlockedChange])

  useEffect(() => {
    if (!userId) {
      setRecord(null)
      onBlockedChange(false)
      return
    }
    setRecord(null)
    onBlockedChange(true)
    void refresh()
  }, [userId, refresh, onBlockedChange])

  useEffect(() => {
    const handleOffline = () => {
      setOnline(false)
      onBlockedChange(true)
    }
    const handleOnline = () => {
      setOnline(true)
      // Reconcile the server's state before allowing a resumed session.
      void refresh()
    }
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [refresh, onBlockedChange])

  useEffect(() => {
    if (!userId || !record?.id || record.status !== 'active' || !supabase || !online) {
      onBlockedChange(Boolean(userId && record?.status !== 'active') || !online)
      return
    }
    onBlockedChange(false)
    let alive = true
    const beat = async () => {
      if (!alive || !navigator.onLine) {
        onBlockedChange(true)
        return
      }
      try {
        const { data, error: beatError } = await supabase!.rpc('ricom_protection_heartbeat', { p_session_id: record.id })
        if (!alive) return
        if (beatError || data !== true) {
          onBlockedChange(true)
          await refresh()
        } else {
          onBlockedChange(false)
        }
      } catch {
        if (alive) onBlockedChange(true)
      }
    }
    const timer = window.setInterval(() => void beat(), record.heartbeat_interval_seconds * 1000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [userId, record?.id, record?.status, record?.heartbeat_interval_seconds, online, refresh, onBlockedChange])

  const runAction = async (action: 'start' | 'pause' | 'resume' | 'stop') => {
    if (!supabase || !userId) {
      setError('Sign in to enable server-side session monitoring.')
      return
    }
    setLoading(true)
    setError('')
    try {
      if (action === 'start') {
        const { error: startError } = await supabase.rpc('ricom_protection_start', {
          p_client_id: clientId.current,
          p_mode: 'demo',
          p_market_symbol: /^[A-Za-z0-9_]{1,32}$/.test(marketSymbol) ? marketSymbol : '1HZ100V',
          p_max_stake: 10,
          p_max_session_loss: 25,
          p_max_open_positions: 1,
          p_heartbeat_interval_seconds: 15,
        })
        if (startError) setError(startError.message)
      } else {
        const fn = action === 'pause' ? 'ricom_protection_pause' : action === 'resume' ? 'ricom_protection_resume' : 'ricom_protection_stop'
        const args = action === 'pause'
          ? { p_session_id: record?.id, p_reason: 'Customer paused the demo session.' }
          : { p_session_id: record?.id }
        const { data, error: actionError } = await supabase.rpc(fn, args)
        if (actionError) setError(actionError.message)
        else if (data !== true) setError('The session state changed on the server. Refresh and review it before continuing.')
      }
      await refresh()
    } catch {
      setError('Connection interrupted. The server watchdog will pause the session if heartbeats stop.')
      onBlockedChange(true)
    } finally {
      setLoading(false)
    }
  }

  const active = record?.status === 'active' && online
  const paused = record?.status === 'safe_paused'
  return <section className="panel safe-disconnect-panel">
    <div className="panel-heading">
      <div><div className="panel-kicker">CUSTOMER PROTECTION · SESSION WATCHDOG</div><h2>Safe-disconnect protection</h2></div>
      <span className={active ? 'safe-state active' : 'safe-state paused'}>{active ? <Wifi size={13}/> : <WifiOff size={13}/>} {active ? 'MONITORING' : paused ? 'SAFE-PAUSED' : online ? 'NOT ARMED' : 'OFFLINE'}</span>
    </div>
    {!userId ? <div className="safe-explainer"><AlertTriangle size={17}/><p>Sign in to enable server-side heartbeat monitoring. Without an account session, Ricom cannot track a device disconnect.</p></div> : <>
      <div className="safe-status-line"><span>Connection</span><strong>{online ? 'Online' : 'Internet unavailable'}</strong></div>
      <div className="safe-status-line"><span>Server heartbeat</span><strong>{record?.heartbeat_at ? new Date(record.heartbeat_at).toLocaleTimeString() : 'Not recorded'}</strong></div>
      <div className="safe-status-line"><span>Session limits</span><strong>$10 max demo stake · $25 session loss cap · 1 open demo position</strong></div>
      {record?.pause_reason && <div className="safe-reason"><AlertTriangle size={14}/>{record.pause_reason}</div>}
      <div className="safe-actions">
        {!record || record.status === 'stopped'
          ? <button className="button button-primary" onClick={() => void runAction('start')} disabled={loading || !online}><Play size={14}/> Start demo monitoring</button>
          : active
            ? <button className="button button-secondary" onClick={() => void runAction('pause')} disabled={loading}><Pause size={14}/> Pause session</button>
            : paused
              ? <button className="button button-primary" onClick={() => void runAction('resume')} disabled={loading || !online}><Play size={14}/> Resume after checking</button>
              : <button className="button button-secondary" onClick={() => void refresh()} disabled={loading}>Refresh protection status</button>}
        {record && record.status !== 'stopped' && <button className="button button-secondary" onClick={() => void runAction('stop')} disabled={loading}><XCircle size={14}/> Stop monitoring</button>}
      </div>
    </>}
    {error && <p className="safe-error">{error}</p>}
    <p className="safe-footnote"><ShieldCheck size={13}/> Demo session watchdog only. The server pauses this session after three missed heartbeats (normally around 45–75 seconds). It blocks Ricom paper entries while paused. It does not close or protect a Deriv contract; live trading remains disabled until authenticated broker-side safeguards are implemented and verified.</p>
  </section>
}
