'use client'

import { useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { EmptyScreen } from '@/components/empty-screen'
import { Skeleton } from '@/components/arc/skeleton/skeleton'
import { useToast } from '@/components/notifications'
import { alertTitle } from '@/lib/alerts/delivery'
import { groupWithAncestors } from '@/lib/targets/group-path'
import type { ProbeSummary } from '@/types/probe-agent'
import { PANE, PANE_ACTION, PANE_ACTIONS, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { AlertEditor, type AlertPayload } from './alert-editor'
import { AlertList } from './alert-list'
import { AlertHistory } from './history'
import { PageFrame } from '../targets/target-page'
import type { Alert, AlertTargetState, GroupOrder, Target } from '@/types/probe'

/**
 * Every alert in one place.
 *
 * Alerts used to be set on each target's own page, one target at a time, so
 * "tell me when anything stops responding" meant making the same rule again
 * for every target and keeping the copies in step by hand. An alert is now
 * made once, here, and ticked for the targets it should watch.
 */

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/** An alert as the API sends it: its dates are still text. */
export interface AlertResponse extends Omit<Alert, 'createdAt' | 'targets'> {
  createdAt: string
  targets: (Omit<AlertTargetState, 'lastFiredAt' | 'lastResolvedAt'> & {
    lastFiredAt: string | null
    lastResolvedAt: string | null
  })[]
}

// ─── The view ───────────────────────────────────────────────────────────────

interface AlertsViewProps {
  alerts: AlertResponse[]
  /** False until the first load has finished. */
  loaded: boolean
  targets: Target[]
  groupOrders: GroupOrder[]
  onChanged: () => Promise<void>
  onSelectTarget: (id: string) => void
  /** Every probe there is, to say which an alert counts. */
  probes?: ProbeSummary[]
  /** The account signed in may look but not change anything: the alerts are shown, not offered for editing. */
  readOnly?: boolean
  /**
   * The alert whose form is open in place of the list: `'new'`, or an
   * alert's id. Null for the list. Part of the address (/alerts/new,
   * /alerts/<id>/edit), so a form can be reloaded and left with Back.
   */
  editor: 'new' | string | null
  onOpenEditor: (which: 'new' | string) => void
  onCloseEditor: () => void
}

/** `'new'` for an alert that does not exist yet. */
type Editing = AlertResponse | 'new' | null

/**
 * The list of alerts, or the form for one in its place. The form used to be
 * a panel sliding in over the right edge of the page: narrow, cut off from
 * the list behind it, and gone at a reload. It is a page of the pane now,
 * like adding a target.
 */
export function AlertsView({
  alerts,
  loaded,
  targets,
  groupOrders,
  onChanged,
  onSelectTarget,
  probes = [],
  readOnly = false,
  editor,
  onOpenEditor,
  onCloseEditor,
}: AlertsViewProps) {
  const { notify, reportError } = useToast()
  const editing: Editing = editor === null ? null : editor === 'new' ? 'new' : alerts.find(alert => alert.id === editor) ?? null
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  // The alert whose history is open.
  const [historyOf, setHistoryOf] = useState<AlertResponse | null>(null)
  // Every group, the ones a monitor sits in and those above them.
  const groups = useMemo(() => [...new Set(targets.flatMap(target => (target.group ? groupWithAncestors(target.group) : [])))].sort(), [targets])

  const targetsById = useMemo(() => new Map(targets.map(target => [target.id, target])), [targets])

  /** Send a change to the API; true if it was accepted. */
  const request = async (url: string, method: string, failure: string, body?: unknown): Promise<boolean> => {
    try {
      const response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!response.ok) {
        const { error } = await response.json().catch(() => ({ error: `Server responded ${response.status}` }))
        reportError(failure, error)
        return false
      }
      await onChanged()
      return true
    } catch (error) {
      reportError(failure, error)
      return false
    }
  }

  const save = async (payload: AlertPayload) => {
    setSaving(true)
    const existing = editing !== 'new' ? editing : null
    const ok = existing
      ? await request(`/api/alerts/${existing.id}`, 'PATCH', 'Could not save the alert', payload)
      : await request('/api/alerts', 'POST', 'Could not create the alert', payload)
    setSaving(false)

    if (ok) {
      onCloseEditor()
      notify({ tone: 'success', title: existing ? 'Alert saved' : 'Alert created', detail: alertTitle(payload) })
    }
  }

  const toggle = async (alert: AlertResponse) => {
    setBusyId(alert.id)
    await request(`/api/alerts/${alert.id}`, 'PATCH', 'Could not update the alert', { enabled: !alert.enabled })
    setBusyId(null)
  }

  // Deleting asks first, in place: an alert ticked for twenty targets is a
  // lot to rebuild after a slip of the hand.
  const remove = async (alert: AlertResponse) => {
    setBusyId(alert.id)
    const deleted = await request(`/api/alerts/${alert.id}`, 'DELETE', 'Could not delete the alert')
    setBusyId(null)
    if (!deleted) throw new Error('Not deleted')
  }

  const purgeTraces = async (alert: AlertResponse) => {
    try {
      const response = await fetch(`/api/alerts/${alert.id}/traces`, { method: 'DELETE' })
      const result = await response.json().catch(() => ({}))
      if (!response.ok) {
        reportError('Could not delete the saved routes', result.error ?? `Server responded ${response.status}`)
        throw new Error('Not deleted')
      }
      const deleted = typeof result.deleted === 'number' ? result.deleted : 0
      notify({
        tone: deleted === 0 ? 'info' : 'success',
        title: deleted === 0 ? 'No saved routes to delete' : `Deleted ${deleted} saved route${deleted === 1 ? '' : 's'}`,
        detail: 'Routes traced by hand were kept.',
      })
    } catch (error) {
      if (error instanceof Error && error.message === 'Not deleted') throw error
      reportError('Could not delete the saved routes', error)
      throw error
    }
  }

  const sendTest = async (alert: AlertResponse) => {
    setBusyId(alert.id)
    try {
      const response = await fetch(`/api/alerts/${alert.id}/test`, { method: 'POST' })
      const result = await response.json().catch(() => ({}))
      if (response.ok && result.ok) {
        notify({ tone: 'success', title: 'Test sent', detail: 'Check wherever its notification URLs deliver to.' })
      } else {
        reportError('The test was not delivered', result.detail ?? result.error ?? `Server responded ${response.status}`)
      }
    } catch (error) {
      reportError('The test was not delivered', error)
    } finally {
      setBusyId(null)
    }
  }

  const firingCount = alerts.filter(
    alert => alert.enabled && alert.targets.some(entry => entry.state === 'firing')
  ).length

  if (editor !== null) {
    if (readOnly) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <EmptyScreen
            art="alerts"
            title="This account can look but not change"
            description="Ask an admin or editor to make or change alerts."
            action={<Button type="button" onClick={onCloseEditor}>Back to the alerts</Button>}
          />
        </div>
      )
    }
    if (!loaded) {
      return (
        <div className={PANE}>
          <Skeleton label="Loading the alert" lines={4} />
        </div>
      )
    }
    if (editing === null) {
      return (
        <div className="flex h-full items-center justify-center p-6">
          <EmptyScreen
            art="missing"
            title="That alert is not here"
            description="It may have been deleted."
            action={<Button type="button" onClick={onCloseEditor}>Back to the alerts</Button>}
          />
        </div>
      )
    }

    return (
      <PageFrame
        title={editing === 'new' ? 'New alert' : `Edit ${alertTitle(editing)}`}
        description="Say what to watch for, which monitors, and who is told."
        wide
        bare
      >
        <AlertEditor
          key={editing === 'new' ? 'new' : editing.id}
          alert={editing === 'new' ? null : editing}
          targets={targets}
          groupOrders={groupOrders}
          groups={groups}
          probes={probes}
          saving={saving}
          onSubmit={save}
          onCancel={onCloseEditor}
          onPurgeTraces={editing !== 'new' ? () => purgeTraces(editing) : undefined}
        />
      </PageFrame>
    )
  }

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Alerts</h1>
          <p className="mt-1 text-sm text-muted-foreground">Get told when a path breaks, instead of finding out here.</p>
        </div>
        {!readOnly && (
          <div className={PANE_ACTIONS}>
            <span className={PANE_ACTION}>
              <Button size="sm" className="w-full" onClick={() => onOpenEditor('new')}>
                <Plus {...ICON} />
                New alert
              </Button>
            </span>
          </div>
        )}
      </header>

      {!loaded ? (
        <Skeleton label="Loading the alerts" lines={3} />
      ) : alerts.length === 0 ? (
        <EmptyScreen
          art="alerts"
          title="No alerts yet"
          description={readOnly
            ? 'An admin or editor can add alerts. An alert tells you when a monitor stops answering or slows down.'
            : 'An alert watches the monitors you tick for a condition you set, such as not answering or latency above a limit, and tells you when it fires and when it clears. Add a notification URL (Discord, Slack, email, ntfy and many more) to have it sent to you as well.'}
          guide="/docs/alerting"
          action={
            readOnly ? undefined : (
              <Button onClick={() => onOpenEditor('new')}>
                <Plus {...ICON} />
                New alert
              </Button>
            )
          }
        />
      ) : (
        <AlertList
          alerts={alerts}
          targets={targets}
          busyId={busyId}
          readOnly={readOnly}
          onSelectTarget={onSelectTarget}
          actions={{ open: onOpenEditor, toggle, test: sendTest, history: setHistoryOf, remove }}
        />
      )}
      <AlertHistory alertId={historyOf?.id ?? null} title={historyOf ? alertTitle(historyOf) : ''} onClose={() => setHistoryOf(null)} />
    </div>
  )
}
