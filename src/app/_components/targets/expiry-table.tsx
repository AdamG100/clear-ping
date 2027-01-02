import { SortableDataTable } from '@/components/arc/sortable-data-table/sortable-data-table'
import type { DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { targetAddressLabel } from '@/lib/probes/config'
import { expiryRank, expiryText } from '@/lib/targets/expiry'
import type { Target } from '@/types/probe'
import styles from '../charts/compare-panel.module.css'
import { LastCheck } from '../monitors/last-check'
import { StatusPill } from '../monitors/status-pill'
import { dateOf, expiryTone } from './expiry-term'
import { MonitorCell } from './monitor-cell'

/**
 * The domains and certificates of a group, the one that runs out first at the
 * top. They have no response time to draw, so this is what a group shows of
 * them in place of a row on its chart.
 */
export function ExpiryTable({ targets, onSelectTarget, menuFor }: {
  targets: Target[]
  onSelectTarget: (id: string) => void
  menuFor: (target: Target) => DropdownItem[]
}) {
  const domains = targets.some(target => target.probeType === 'domainExpiry')
  const certificates = targets.some(target => target.probeType === 'ssl')
  const title = domains && certificates ? 'Domains and certificates' : domains ? 'Domains' : 'Certificates'
  const heldWith = domains && certificates ? 'Registrar or issuer' : domains ? 'Registrar' : 'Issued by'

  return (
    <section className="rounded-3xl border border-border bg-card p-4 @2xl/main:p-6">
      <h2 className="text-sm font-medium text-foreground">{title}</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">When each one runs out, soonest first.</p>
      <div className={`${styles.legend} mt-4`}>
        <SortableDataTable
          autoLayout
          caption={`${title}, and when each runs out`}
          itemName={{ one: 'monitor', other: 'monitors' }}
          rowKey="id"
          defaultSort={{ key: 'left', direction: 'asc' }}
          rows={targets.map(target => ({
            id: target.id,
            name: target.name,
            status: target.id,
            left: expiryRank(target.expiry),
            expiresAt: target.expiry?.expiresAt ?? null,
            heldWith: target.expiry?.heldWith ?? null,
            checked: target.lastCheck?.getTime() ?? null,
            target,
          }))}
          columns={[
            {
              key: 'name',
              label: 'Monitor',
              render: (_, { target }) => <MonitorCell target={target} address={targetAddressLabel(target)} onOpen={onSelectTarget} menuFor={menuFor} />,
            },
            { key: 'status', label: 'Status', sortable: false, render: (_, { target }) => <span className="flex"><StatusPill target={target} /></span> },
            {
              key: 'left',
              label: 'Time left',
              numeric: true,
              render: (_, { target }) => <span className="font-medium" style={{ color: expiryTone(target) }}>{expiryText(target.expiry)}</span>,
            },
            { key: 'expiresAt', label: 'Expires', numeric: true, render: value => (value === null ? '—' : dateOf(value as number)) },
            { key: 'heldWith', label: heldWith, render: value => <span className="text-muted-foreground">{(value as string | null) ?? '—'}</span> },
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
