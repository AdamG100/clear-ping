'use client'

import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Alert } from '@/components/arc/alert/alert'
import { CodeBlock } from '@/components/arc/code-block/code-block'
import { ConfirmMorph } from '@/components/arc/confirm-morph/confirm-morph'
import { CopyButton } from '@/components/arc/copy-button/copy-button'
import { formatDuration } from '@/lib/heartbeat/timing'
import { relativeTime } from '@/lib/targets/monitor-state'
import type { Target } from '@/types/probe'

/**
 * The URL a cron job calls, with the lines to put in its crontab. Only for
 * someone who may change the monitor: the URL is all a job needs to be heard,
 * so the dashboard asks for it separately and it is never part of a monitor's
 * own data, an export or a share.
 */

/** A crontab line that runs at the period the monitor expects, as near as cron can say it. */
function cronSchedule(period: number): string {
  if (period < 3600) return `*/${Math.max(1, Math.round(period / 60))} * * * *`
  if (period < 86_400) return `0 */${Math.max(1, Math.round(period / 3600))} * * *`
  if (period < 7 * 86_400) return '0 3 * * *'
  return '0 3 * * 0'
}

export function CronJobPanel({ target }: { target: Pick<Target, 'id' | 'name' | 'probeConfig' | 'lastCheck'> }) {
  const [token, setToken] = useState<string | null>(null)
  // When the job last called, or null while it never has.
  const [lastPingAt, setLastPingAt] = useState<number | null | undefined>(undefined)
  const [problem, setProblem] = useState<string | null>(null)
  const [origin, setOrigin] = useState('')

  // The page the URL is for is the one the dashboard is open at.
  useEffect(() => {
    let current = true
    void (async () => {
      try {
        const response = await fetch(`/api/targets/${target.id}/heartbeat`, { cache: 'no-store' })
        if (!response.ok) throw new Error(((await response.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The URL could not be loaded')
        const found = (await response.json()) as { token: string; lastPingAt: number | null }
        if (!current) return
        setOrigin(window.location.origin)
        setToken(found.token)
        setLastPingAt(found.lastPingAt)
        setProblem(null)
      } catch (error) {
        if (!current) return
        setToken(null)
        setProblem(error instanceof Error ? error.message : 'The URL could not be loaded')
      }
    })()
    return () => { current = false }
    // Again when a reading arrives, so "waiting" gives way to the first call.
  }, [target.id, target.lastCheck])

  const renew = async () => {
    const response = await fetch(`/api/targets/${target.id}/heartbeat`, { method: 'POST' })
    if (!response.ok) throw new Error('A new URL could not be made')
    setToken(((await response.json()) as { token: string }).token)
  }

  const url = token ? `${origin}/api/heartbeat/${token}` : ''
  const period = target.probeConfig?.period ?? 3600
  const schedule = cronSchedule(period)

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-4 @2xl/main:p-5" aria-label="The cron job's URL">
      <div>
        <h2 className="text-sm font-medium text-foreground">
          The cron job&apos;s URL
          {lastPingAt === null && <span className="ml-2 font-normal text-muted-foreground">Waiting for the first call</span>}
          {typeof lastPingAt === 'number' && <span className="ml-2 font-normal text-muted-foreground">Last called {relativeTime(lastPingAt)}</span>}
        </h2>
        <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          Have the job call this each time it runs. It expects a call every {formatDuration(period)}; one that does not come is a down reading.
          Anyone with the URL can report in for this monitor, so keep it out of anything public.
        </p>
      </div>

      {problem && <Alert tone="danger" title="The URL is not available">{problem}</Alert>}

      {url && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 basis-full break-all @xl/main:flex-1 @xl/main:basis-0 rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs text-foreground" data-testid="cron-url">{url}</code>
            <CopyButton value={url} label="Copy URL" />
            <CopyButton value={`curl -fsS -m 10 --retry 3 ${url}`} label="Copy curl" />
          </div>

          <CodeBlock
            filename="Crontab"
            language="bash"
            code={`${schedule} /path/to/job.sh && curl -fsS -m 10 --retry 3 ${url} > /dev/null`}
          />
          <CodeBlock
            filename="Also say when it starts, or that it failed"
            language="bash"
            code={`curl -fsS -m 10 ${url}/start\n/path/to/job.sh && curl -fsS -m 10 ${url} || curl -fsS -m 10 ${url}/fail`}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Both GET and POST work. <code>/start</code> begins a timed run, and <code>/fail</code> reports a run that went wrong, which is a down reading straight away.
          </p>

          <ConfirmMorph
            label="Make a new URL"
            icon={<RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />}
            prompt="The old URL stops working at once. Make a new one?"
            confirmLabel="Make a new URL"
            doneLabel="New URL made"
            onConfirm={renew}
          />
        </>
      )}
    </section>
  )
}
