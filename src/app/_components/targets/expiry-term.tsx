import { cn } from '@/lib/utils'
import { inDisplayZone } from '@/lib/time-zone'
import { SOON_DAYS } from '@/lib/targets/expiry'
import type { Target } from '@/types/probe'

/**
 * The pieces a certificate's page and a domain's page share: a countdown to
 * the day it runs out, drawn from the day it began, and a labelled fact.
 */

export const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', inDisplayZone({ month: 'short', day: 'numeric', year: 'numeric' }))

/** The colour of a countdown: red once it has run out, amber when it is close. */
export function countdownTone(daysLeft: number | undefined): string {
  if (daysLeft === undefined) return 'var(--text-secondary)'
  return daysLeft < 0 ? 'var(--danger)' : daysLeft < SOON_DAYS ? 'var(--warning)' : 'var(--success)'
}

/**
 * The colour of a monitor's days left in a table. Grey for one that is paused,
 * and for one that fails for another reason: days left on a certificate nobody
 * would trust are not good news.
 */
export function expiryTone(target: Pick<Target, 'status' | 'isOnline' | 'expiry'>): string {
  const daysLeft = target.expiry?.daysLeft
  const failing = target.isOnline === false && (daysLeft ?? 0) >= 0
  return countdownTone(target.status === 'paused' || failing ? undefined : daysLeft)
}

export function Fact({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className={cn('mt-0.5 break-words text-sm font-medium text-foreground', mono && 'font-mono')}>{children}</dd>
    </div>
  )
}

/** The big number and what it counts: "214 days left, until Jul 10, 2027". */
export function Countdown({ daysLeft, expiresAt, tone }: { daysLeft: number; expiresAt: number; tone: string }) {
  return (
    <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="text-4xl font-medium tabular-nums" style={{ color: tone }}>
        {daysLeft < 0 ? -daysLeft : daysLeft}
      </span>
      <span className="text-sm text-foreground">
        {daysLeft < 0
          ? `day${daysLeft === -1 ? '' : 's'} since it expired on ${dateOf(expiresAt)}`
          : `day${daysLeft === 1 ? '' : 's'} left, until ${dateOf(expiresAt)}`}
      </span>
    </p>
  )
}

/** From the day it began to the day it runs out, with today marked on the way. */
export function Term({ startedAt, expiresAt, now, tone, started }: { startedAt: number; expiresAt: number; now: number; tone: string; started: string }) {
  const span = expiresAt - startedAt
  if (span <= 0) return null
  const gone = Math.min(1, Math.max(0, (now - startedAt) / span))
  return (
    <div className="mt-5">
      <div className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${gone * 100}%`, backgroundColor: tone }} />
      </div>
      <div className="mt-1.5 flex justify-between gap-4 font-mono text-[11px] text-muted-foreground">
        <span>{started} {dateOf(startedAt)}</span>
        <span>Expires {dateOf(expiresAt)}</span>
      </div>
    </div>
  )
}
