'use client'

import { useCallback, useEffect, useState } from 'react'
import { Alert } from '@/components/arc/alert/alert'
import { Button } from '@/components/arc/button/button'
import { useToast } from '@/components/notifications'
import { canAdminister, isRole, type Role } from '@/lib/security/roles'
import { notifySecurityChanged, SECURITY_CHANGED } from './security-changed'

interface AdviceStatus {
  adviseSignIn: boolean
  accountExists: boolean
  signedIn: { username: string; role: Role } | null
}

function readStatus(body: unknown): AdviceStatus | null {
  if (!body || typeof body !== 'object') return null
  const status = body as Record<string, unknown>
  const signed = status.signedIn
  let signedIn: AdviceStatus['signedIn'] = null
  if (signed && typeof signed === 'object') {
    const person = signed as Record<string, unknown>
    if (typeof person.username === 'string' && isRole(person.role)) {
      signedIn = { username: person.username, role: person.role }
    }
  }
  return {
    adviseSignIn: status.adviseSignIn === true,
    accountExists: status.accountExists === true,
    signedIn,
  }
}

async function loadStatus(): Promise<AdviceStatus | null> {
  const response = await fetch('/api/auth/status').catch(() => null)
  if (!response?.ok) return null
  return readStatus(await response.json().catch(() => null))
}

/**
 * What the banner says, in two parts: the lead is enough on a phone, and the
 * rest (what to do about it) joins it where there is room.
 */
function copyFor(status: AdviceStatus, asking: 'signin' | 'leave' | null): { lead: string; rest: string } {
  const lead = 'Anyone who can reach this address can use the dashboard, the API and assistants.'
  if (asking === 'leave') {
    return { lead: 'Leave sign-in off only when this address is not reachable from the internet.', rest: 'Anyone who can open it can still use the dashboard, the API and assistants.' }
  }
  if (asking === 'signin') {
    return {
      lead: 'Turn sign-in on? Everyone then has to sign in to see ClearPing.',
      rest: 'Scripts and assistants need a key. You stay signed in, and you can turn it off again under Settings, Access.',
    }
  }
  const open = 'On your own network that is fine. On a server the internet can reach, turn sign-in on.'
  if (!status.accountExists) {
    return { lead, rest: `${open} Create the first account. It can turn sign-in on, and set up single sign-on with Authentik or any OpenID Connect provider.` }
  }
  if (!status.signedIn) return { lead, rest: `${open} Sign in to turn sign-in on, or to set up single sign-on.` }
  if (canAdminister(status.signedIn.role)) {
    return { lead, rest: `${open} Single sign-on with Authentik, or any OpenID Connect provider, is another way in once sign-in is on.` }
  }
  return { lead, rest: `${open} An admin has to turn sign-in on.` }
}

/**
 * The first thing a new install asks: turn sign-in on, or set up single
 * sign-on. It sits above every page until sign-in is required, or an admin
 * says this stays on the network. A visitor cannot put it away.
 */
export function SetupAdvice({ pageKey, onSetupSso }: { pageKey: string; onSetupSso: () => void }) {
  const { notify, reportError } = useToast()
  const [status, setStatus] = useState<AdviceStatus | null>(null)
  const [busy, setBusy] = useState<'signin' | 'dismiss' | null>(null)
  // What an admin is being asked before it happens: turning sign-in on, or leaving it off for good.
  const [asking, setAsking] = useState<'signin' | 'leave' | null>(null)

  const refresh = useCallback(async () => {
    const next = await loadStatus()
    if (next) setStatus(next)
  }, [])

  useEffect(() => {
    let current = true
    void loadStatus().then(next => {
      if (current && next) setStatus(next)
    })
    return () => {
      current = false
    }
  }, [pageKey])

  useEffect(() => {
    const onChange = () => {
      void refresh()
    }
    window.addEventListener(SECURITY_CHANGED, onChange)
    return () => window.removeEventListener(SECURITY_CHANGED, onChange)
  }, [refresh])

  if (!status?.adviseSignIn) return null

  const admin = status.signedIn !== null && canAdminister(status.signedIn.role)

  const goToSignIn = () => {
    const here = `${window.location.pathname}${window.location.search}`
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- the sign-in page is its own app shell; a full load, as signing in is
    window.location.href = `/login?next=${encodeURIComponent(here)}`
  }

  const turnOn = async () => {
    setBusy('signin')
    try {
      const response = await fetch('/api/security', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loginRequired: true }),
      })
      const body: { error?: unknown } = await response.json().catch(() => ({}))
      if (!response.ok) {
        reportError('Could not turn sign-in on', typeof body.error === 'string' ? body.error : undefined)
        return
      }
      setStatus(current => (current ? { ...current, adviseSignIn: false } : current))
      notify({ id: 'sign-in-on', tone: 'success', title: 'Sign-in is on', detail: 'Everyone has to sign in to see ClearPing now.' })
      // Settings → Access listens, and shows the switches as they are now.
      notifySecurityChanged()
    } finally {
      setBusy(null)
      setAsking(null)
    }
  }

  const dismiss = async () => {
    setBusy('dismiss')
    try {
      const response = await fetch('/api/security', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupAdviceDismissed: true }),
      })
      const body: { error?: unknown } = await response.json().catch(() => ({}))
      if (!response.ok) {
        reportError('Could not save that choice', typeof body.error === 'string' ? body.error : undefined)
        return
      }
      setStatus(current => (current ? { ...current, adviseSignIn: false } : current))
      notifySecurityChanged()
    } finally {
      setBusy(null)
    }
  }

  const { lead, rest } = copyFor(status, admin ? asking : null)
  const actions = admin ? (
    asking === 'signin' ? (
      <>
        <Button type="button" size="sm" loading={busy === 'signin'} disabled={busy !== null} onClick={() => { void turnOn() }}>
          Yes, turn on sign-in
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy !== null} onClick={() => setAsking(null)}>
          Back
        </Button>
      </>
    ) : asking === 'leave' ? (
      <>
        <Button type="button" size="sm" variant="danger" loading={busy === 'dismiss'} disabled={busy !== null} onClick={() => { void dismiss() }}>
          Leave sign-in off
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy !== null} onClick={() => setAsking(null)}>
          Back
        </Button>
      </>
    ) : (
      <>
        <Button type="button" size="sm" disabled={busy !== null} onClick={() => setAsking('signin')}>
          Turn on sign-in
        </Button>
        <Button type="button" size="sm" variant="secondary" disabled={busy !== null} onClick={onSetupSso}>
          Set up single sign-on
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy !== null} onClick={() => setAsking('leave')}>
          This stays on my network
        </Button>
      </>
    )
  ) : status.signedIn === null ? (
    <Button type="button" size="sm" onClick={goToSignIn}>
      {status.accountExists ? 'Sign in' : 'Create an account'}
    </Button>
  ) : null

  return (
    <div className="px-4 pt-3 @2xl/main:px-6 @2xl/main:pt-6">
      <div className="max-w-3xl">
        {/* The buttons are inside the card, so on a phone the banner is one compact block. */}
        <Alert tone="warning" title="Sign-in is off">
          <span>
            {lead}
            <span className="hidden @2xl/main:inline"> {rest}</span>
          </span>
          {actions && <span className="mt-2.5 flex flex-wrap items-center gap-2">{actions}</span>}
        </Alert>
      </div>
    </div>
  )
}
