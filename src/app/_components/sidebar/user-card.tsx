'use client'

import { LogIn, LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Avatar } from '@/components/arc/avatar/avatar'
import { Button } from '@/components/arc/button/button'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { ROLE_LABEL } from '@/lib/security/roles'
import type { SignedIn } from '../dashboard/use-signed-in'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** Ends the session, and goes where signing out leads: the sign-in page, or the identity provider's own sign-out. */
async function signOut() {
  const answer = await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
  const body = await answer?.json().catch(() => ({}))
  const providerSignOut = typeof body?.redirect === 'string' && /^https?:\/\//.test(body.redirect) ? body.redirect : null
  window.location.href = providerSignOut ?? new URL('/login', window.location.href).href
}

/**
 * Who is signed in, at the foot of the sidebar, with the way to sign out. A
 * visitor to a ClearPing that lets anyone look is offered signing in instead.
 * Nothing at all where sign-in is off: there is no one to name.
 */
export function UserCard({ signedIn }: { signedIn: SignedIn | null }) {
  const router = useRouter()
  if (!signedIn) return null

  return (
    <div className="flex items-center gap-3 rounded-xl border border-sidebar-border bg-sidebar-group px-3 py-2">
      <Avatar name={signedIn.username} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-sidebar-foreground">{signedIn.username}</p>
        <p className="truncate text-xs text-muted-foreground">{signedIn.guest ? 'Not signed in' : ROLE_LABEL[signedIn.role]}</p>
      </div>
      {signedIn.guest ? (
        <Tooltip content="Sign in">
          <Button type="button" variant="ghost" size="sm" aria-label="Sign in" onClick={() => router.push('/login')}>
            <LogIn {...ICON} />
          </Button>
        </Tooltip>
      ) : (
        <Tooltip content="Sign out">
          <Button type="button" variant="ghost" size="sm" aria-label="Sign out" onClick={() => void signOut()}>
            <LogOut {...ICON} />
          </Button>
        </Tooltip>
      )}
    </div>
  )
}
