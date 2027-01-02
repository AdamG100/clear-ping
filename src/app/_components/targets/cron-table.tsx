import { SortableDataTable } from '@/components/arc/sortable-data-table/sortable-data-table'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { formatDuration, periodOf } from '@/lib/heartbeat/timing'
import { runText } from '@/lib/targets/monitor-state'
import { uptimeText, uptimeTone } from '@/lib/targets/uptime'
import type { Target } from '@/types/probe'
import styles from '../charts/compare-panel.module.css'
import { useOverview } from '../dashboard/use-overview'
import { LastCheck } from '../monitors/last-check'
import { StatusPill } from '../monitors/status-pill'
import { MonitorCell } from './monitor-cell'

/**
 * The cron jobs of a group: whether each one's newest run came in, and how long
 * it took. They wait for a call and have no response time to draw, so this is
 * what a group shows of them in place of a row on its chart.
 */
export function CronTable({ targets, refreshKey, onSelectTarget, menuFor, reportError }: {
  targets: Target[]
  /** Moves on whenever one of them has a new reading. */
  refreshKey: number
  onSelectTarget: (id: string) => void
  menuFor: (target: Target) => DropdownItem[]
  reportError: (title: string, error?: unknown) => void
}) {
  const day = useOverview(refreshKey, reportError)
  const uptimeById = new Map((day?.targets ?? []).map(entry => [entry.targetId, entry.probes > 0 ? entry.uptimePercent : null]))

  return (
    <section className="rounded-3xl border border-border bg-card p-4 @2xl/main:p-6">
      <h2 className="text-sm font-medium text-foreground">Cron jobs</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">How each job&apos;s newest run went.</p>
      <div className={`${styles.legend} mt-4`}>
        <SortableDataTable
          autoLayout
          caption="Cron jobs, and how each one's newest run went"
          itemName={{ one: 'monitor', other: 'monitors' }}
          rowKey="id"
          rows={targets.map(target => ({
            id: target.id,
            name: target.name,
            status: target.id,
            took: target.lastRun?.runMs ?? null,
            every: periodOf(target.probeConfig),
            uptime: uptimeById.get(target.id) ?? null,
            checked: target.lastCheck?.getTime() ?? null,
            target,
          }))}
          columns={[
            { key: 'name', label: 'Monitor', render: (_, { target }) => <MonitorCell target={target} onOpen={onSelectTarget} menuFor={menuFor} /> },
            { key: 'status', label: 'Status', sortable: false, render: (_, { target }) => <span className="flex"><StatusPill target={target} /></span> },
            { key: 'took', label: 'Run time', numeric: true, render: (_, { target }) => runText(target.lastRun) },
            { key: 'every', label: 'Expected every', numeric: true, render: value => <span className="text-muted-foreground">{formatDuration(value as number)}</span> },
            { key: 'uptime', label: 'Uptime (24h)', numeric: true, render: value => <span className={uptimeTone(value as number | null)}>{uptimeText(value as number | null)}</span> },
            {
              key: 'checked',
              label: 'Last check',
              numeric: true,
              render: value => <span className="text-muted-foreground"><LastCheck at={(value as number | null) ?? undefined} /></span>,
            },
          ]}
        />
      </div>
    </section>
  )
}
