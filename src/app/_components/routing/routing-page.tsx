'use client'

import { useState, type FormEvent } from 'react'
import { ChevronRight, Database, Network, RadioTower, Server, Plus, Settings } from 'lucide-react'
import { Badge } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { MetricCard } from '@/components/arc/metric-card/metric-card'
import { EmptyScreen } from '@/components/empty-screen'
import { Input } from '@/components/arc/input/input'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { useToast } from '@/components/notifications'
import { addressIn, isAddress, isPublicAddress } from '@/lib/bgp/prefix'
import type { BgpHandovers, BgpOverview, BgpPrefixSummary } from '@/types/bgp'
import type { GroupOrder, Target } from '@/types/probe'
import { PANE, PANE_HEADER, PANE_TITLE } from '../dashboard/pane-layout'
import { TargetChecklist } from '../targets/target-checklist'
import { RegionBars, shareColor } from './region-visibility'
import SegmentedControl from '@/components/arc/segmented-control/segmented-control'
import { VisibilityHistory } from './visibility-history'
import { NetworkExplorer } from './network-explorer'
import { EventFeed } from './event-feed'
import { PrefixPage } from './prefix-page'
import { FIELD, HEAD, NOTE, OriginBadges, useInsight, type Checks } from './insight-data'
import { RoutingSkeleton } from './skeleton'
import { asLabel, ago, CONNECTION_LABEL, CONNECTION_TONE, SOURCE_NOTE, STATE_COLOR, STATE_LABEL, STATE_TONE } from './state'
import { distinctHandovers, HandoverBadge } from './handover'
import { NetworkDialog } from './network-dialog'
import { ResourcePreview } from './resource-preview'
import { useBgpOverview } from './use-bgp'

/**
 * BGP monitoring: the prefixes watched and how each is carried, as RIPE RIS's
 * route collectors see it. A tool of its own within ClearPing, for networks
 * that run their own address space, and off until it is turned on in Settings.
 */

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
const PANEL = 'rounded-3xl border border-border bg-card p-4 text-foreground @2xl/main:p-6'

function ConnectionBadge({ overview }: { overview: BgpOverview }) {
  const { connection } = overview
  const state = overview.enabled ? connection.state : 'off'
  return (
    <Tooltip content={connection.error && state === 'offline' ? connection.error : 'RIPE NCC’s stream of the BGP updates its route collectors receive'}>
      <span>
        <Badge tone={CONNECTION_TONE[state]}>
          {state === 'live' && <span className="mr-1 inline-block size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" aria-hidden="true" />}
          {CONNECTION_LABEL[state]}
        </Badge>
      </span>
    </Tooltip>
  )
}

/** What it is and what turning it on does, before it is on. */
function Intro({ onTurnOn }: { onTurnOn?: () => void }) {
  return (
    <section className={PANEL}>
      <div className="flex max-w-3xl flex-col gap-4">
        <span className="flex size-10 items-center justify-center rounded-xl border border-border bg-muted text-primary">
          <Network {...ICON} size={20} />
        </span>
        <div className="space-y-2">
          <h2 className="text-lg font-medium">Watch your prefixes in BGP</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            For networks that announce their own address space. ClearPing follows the routes to the prefixes you pick,
            live, as RIPE RIS route collectors at exchanges on every continent see them. You are told when a prefix is
            withdrawn, when traffic to it moves to a different upstream (DDoS scrubbing taking over from the exchange, say),
            when a more-specific appears, and when another network announces it.
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            It is off until you turn it on in Settings. Then ClearPing keeps one connection open to RIS Live
            (ris-live.ripe.net) and asks RIPEstat (stat.ripe.net) and PeeringDB (peeringdb.com) about the prefixes you
            watch. Updates are kept for two days, route changes for two weeks and visibility history for 30 days.
          </p>
        </div>
        {onTurnOn ? (
          <div>
            <Button onClick={onTurnOn}>
              <Settings {...ICON} />
              Turn it on in Settings
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">An admin can turn it on in Settings.</p>
        )}
      </div>
    </section>
  )
}

/** The IP address a target is at, if it is known: a public one is what BGP can follow. */
function addressOf(target: Target): string | null {
  const address = isAddress(target.host) ? target.host : target.resolvedAddress
  return address && isPublicAddress(address) ? address : null
}

/** What was typed, as the separate addresses and prefixes in it. */
function wordsOf(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).filter(Boolean))]
}

/**
 * Adding a prefix to watch, in a dialog: the page is the list, not the form.
 * The box holds every address and prefix to watch, separated by commas;
 * ticking a target puts its address there and unticking takes it out, so what
 * will be watched is always what the box says.
 */
function AddPrefixDialog({
  open,
  onOpenChange,
  onAdded,
  targets,
  groupOrders,
  watched,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdded: () => void
  /** Your targets, to choose from. */
  targets: Target[]
  groupOrders: GroupOrder[]
  /** The prefixes already watched. */
  watched: string[]
}) {
  const { notify, reportError } = useToast()
  const [resource, setResource] = useState('')
  const [label, setLabel] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Targets with a public address. Those a watched prefix already holds are
  // not offered: ticking one could do nothing.
  const usable = targets.flatMap(target => {
    const address = addressOf(target)
    return address ? [{ target, address }] : []
  })
  const choices = usable.filter(each => !watched.some(prefix => addressIn(each.address, prefix)))
  const coveredCount = usable.length - choices.length
  const words = wordsOf(resource)
  // A target is ticked when its address is in the box, however it got there.
  const chosen = new Set(choices.filter(each => words.includes(each.address)).map(each => each.target.id))

  const tick = (next: Set<string>) => {
    const added = choices.filter(each => next.has(each.target.id) && !chosen.has(each.target.id)).map(each => each.address)
    // Targets that share an address tick and untick together: unticking one takes the address out.
    const removed = new Set(choices.filter(each => !next.has(each.target.id) && chosen.has(each.target.id)).map(each => each.address))
    const kept = words.filter(word => !removed.has(word))
    setResource([...new Set([...kept, ...added])].join(', '))
    setProblem(null)
  }

  // Closed, it starts empty next time rather than with what was ticked before.
  const change = (next: boolean) => {
    if (busy) return
    if (!next) {
      setResource('')
      setLabel('')
      setProblem(null)
    }
    onOpenChange(next)
  }

  /** The label for one address or prefix: what was typed for a single one, else a ticked target's own name. */
  const labelFor = (word: string) => {
    const typed = label.trim()
    if (typed && words.length === 1) return typed
    return choices.find(each => each.address === word)?.target.name ?? typed
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (words.length === 0) {
      setProblem('Give an IP address or a prefix, or tick a monitor')
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      const added: BgpPrefixSummary[] = []
      // Two addresses in one announced prefix: the second finds it watched already, which is not a failure.
      const already: string[] = []
      const failed: { word: string; reason: string }[] = []
      for (const word of words) {
        const response = await fetch('/api/bgp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ resource: word, label: labelFor(word) }),
        })
        const body = await response.json().catch(() => null)
        if (response.ok) added.push(body as BgpPrefixSummary)
        else if (response.status === 409) already.push(word)
        else failed.push({ word, reason: body?.error ?? `Server responded ${response.status}` })
      }
      if (added.length > 0) {
        notify({
          tone: 'success',
          title: added.length === 1 ? `Watching ${added[0].prefix}` : `Watching ${added.length} prefixes`,
          detail:
            added.length === 1
              ? `${added[0].address ? `The announced prefix that holds ${added[0].address}. ` : ''}Its routes are being read from RIPEstat, which can take a minute.`
              : `${added.map(each => each.prefix).join(', ')}. Their routes are being read from RIPEstat, which can take a minute.`,
        })
        onAdded()
      }
      if (already.length > 0) {
        notify({
          tone: 'info',
          title: `${already.length === 1 ? already[0] : `${already.length} of them`} already watched`,
          detail: 'The announced prefix that holds it is watched already, so nothing more was added.',
        })
      }
      if (failed.length > 0) {
        // What was added is done; what failed stays in the box to be put right.
        setResource(failed.map(each => each.word).join(', '))
        setProblem(failed.map(each => (words.length > 1 ? `${each.word}: ${each.reason}` : each.reason)).join('. '))
        return
      }
      setResource('')
      setLabel('')
      onOpenChange(false)
    } catch (error) {
      reportError('Could not watch that', error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        title="Watch a prefix"
        description="Give a prefix, or an IP address to watch the announced prefix it sits in, following the most specific route to it."
        style={{ width: 'min(calc(100vw - 2rem), 600px)' }}
      >
        <form onSubmit={submit} noValidate className="space-y-4 text-foreground">
          <Input
            label="IP addresses or prefixes"
            placeholder="203.0.113.10 or 203.0.113.0/24, separated by commas"
            value={resource}
            onChange={event => setResource(event.target.value)}
            error={problem ?? undefined}
            required
            spellCheck={false}
            autoComplete="off"
            autoFocus
          />
          <ResourcePreview resource={words.length === 1 ? words[0] : ''} />
          <Input
            label="Label"
            placeholder={words.length > 1 ? 'Each ticked monitor is labelled with its name' : 'Game servers, Johannesburg'}
            value={label}
            onChange={event => setLabel(event.target.value)}
          />
          {choices.length > 0 && (
            // Disabled while watching, so what is ticked cannot change under it.
            <fieldset className="space-y-2" disabled={busy}>
              <legend className="text-sm font-medium">Or tick your monitors</legend>
              <p className="text-xs text-muted-foreground">
                Ticking a monitor puts its address in the box above, and unticking takes it out. Each is labelled with the
                monitor&apos;s name; a label given is used when there is only one.
              </p>
              <TargetChecklist
                targets={choices.map(({ target, address }) => ({ ...target, host: address }))}
                groupOrders={groupOrders}
                selected={chosen}
                onChange={tick}
                searchable
                maxHeight="min(14rem, 28dvh)"
              />
            </fieldset>
          )}
          {coveredCount > 0 && (
            <p className="text-xs text-muted-foreground">
              {coveredCount === usable.length ? 'Every one of your monitors is' : `${coveredCount} of your monitors ${coveredCount === 1 ? 'is' : 'are'}`} in
              a prefix already watched, so {coveredCount === 1 ? 'it is' : 'they are'} not listed.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            It is added at once and its routes read from RIPEstat in the background; how it is carried when they arrive
            is taken as normal.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => change(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              <Plus {...ICON} />
              Watch
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PrefixRow({ prefix, names, now, onOpen, checks, handovers }: { handovers: BgpHandovers | undefined | null; checks: Checks | undefined | null; prefix: BgpPrefixSummary; names: Record<number, string>; now: number; onOpen: () => void }) {
  const { status } = prefix
  const { seen, total } = status.visibility
  const origins = status.origins.map(asn => asLabel(asn, names)).join(', ')
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-4 text-left @5xl/main:gap-4 transition-colors hover:bg-muted/50 @2xl/main:px-6 @5xl/main:grid-cols-[minmax(0,1.6fr)_9rem_minmax(0,1fr)_10rem_1rem]"
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="break-all font-mono text-sm font-medium">{prefix.prefix}</p>
          {status.origins.map(asn => <OriginBadges key={asn} checks={checks} asn={asn} prefix={prefix.prefix} />)}
        </div>
        <p className="mt-1 break-words text-xs text-muted-foreground">{prefix.label}</p>
        <p className="mt-0.5 break-words text-xs text-muted-foreground">{origins || (status.state === 'learning' ? 'Checking origin' : 'No current origin')}</p>
        {/* How each probe's network hands over to reach it: an exchange, a PNI or transit. */}
        {(handovers?.prefixes[prefix.id] ?? []).length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
            {handovers!.prefixes[prefix.id].map(each => (
              <li key={each.probe} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                {each.name}
                {distinctHandovers(each.handovers).map((handover, index) => (
                  <HandoverBadge key={index} handover={handover} names={handovers!.asNames} probe={each.name} />
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="justify-self-end @5xl/main:justify-self-start">
        <Badge tone={STATE_TONE[status.state]}>{STATE_LABEL[status.state]}</Badge>
        <p className="mt-1 text-xs text-muted-foreground">{status.lastChange && now ? ago(status.lastChange, now) : 'No changes'}</p>
      </div>
      <div className="min-w-0 space-y-2">
        <p className="text-xs tabular-nums">{total ? Math.round(seen / total * 100) + '% ' : ''}<span className="text-muted-foreground">{seen}/{total} peers</span></p>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="h-full rounded-full" style={{ width: total ? (seen / total) * 100 + '%' : 0, background: shareColor(status.visibility) }} />
        </div>
        <p className="text-xs text-muted-foreground">{status.upstreams.length} upstream{status.upstreams.length === 1 ? '' : 's'}</p>
      </div>
      <div className="max-w-full justify-self-end"><RegionBars byRegion={status.byRegion} /></div>
      <ChevronRight {...ICON} className="hidden text-muted-foreground @5xl/main:block" />
      {status.state !== 'normal' && status.reasons[0] && (
        <p className="col-span-full text-xs" style={{ color: STATE_COLOR[status.state] }}>{status.reasons[0]}</p>
      )}
    </button>
  )
}

const sections = [
  { value: 'overview', label: 'Overview' }, { value: 'networks', label: 'Networks' },
  { value: 'paths', label: 'Topology' }, { value: 'probes', label: 'Probes' }, { value: 'events', label: 'Events' },
]

export function RoutingPage({
  readOnly,
  targets,
  groupOrders,
  onOpenPrefix,
  onSelectTarget,
  onTurnOn,
  reportError,
}: {
  readOnly: boolean
  /** Your targets, to choose prefixes to watch from. */
  targets: Target[]
  groupOrders: GroupOrder[]
  onOpenPrefix: (id: string) => void
  onSelectTarget: (id: string) => void
  /** Open Settings where it is turned on: for an admin, who can. */
  onTurnOn?: () => void
  reportError: (title: string, error?: unknown) => void
}) {
  const { data: overview, fetchedAt, reload } = useBgpOverview(reportError)
  const [adding, setAdding] = useState(false)
  const [settingNetwork, setSettingNetwork] = useState(false)

  const probes = overview?.local ? [overview.local, ...overview.agents.filter(agent => agent.included)] : []
  const networks = probes.map(probe => ({
    ...probe,
    asns: probe === overview?.local && overview.homeAsns.length ? overview.homeAsns : probe.detectedAsn ? [probe.detectedAsn] : [],
  }))
  const [section, setSection] = useState('overview')
  const [selected, setSelected] = useState('')
  const [family, setFamily] = useState('')
  const checks = useInsight('validation', {}, !!overview?.enabled && !!overview.prefixes.length)
  const handovers = useInsight('handovers', {}, !!overview?.enabled && !!overview.prefixes.length && section === 'overview')
  const prefixes = overview?.prefixes ?? []
  const visible = prefixes.filter(p => !family || p.prefix.includes(':') === (family === '6'))
  const active = visible.find(p => p.id === selected) ?? visible[0]
  const learning = overview?.prefixes.filter(each => each.status.state === 'learning').length ?? 0
  const attention = overview?.prefixes.filter(each => !['normal', 'learning'].includes(each.status.state)) ?? []

  return (
    <div className={PANE}>
      <header className={PANE_HEADER}>
        <div className="min-w-0">
          <h1 className={PANE_TITLE}>Routing</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Track BGP changes and compare paths from your probes.
          </p>
        </div>
        {overview && (
          <div className="flex flex-wrap items-center gap-3">
            <ConnectionBadge overview={overview} />
            {!readOnly && overview.enabled && (
              <Button onClick={() => setAdding(true)}>
                <Plus {...ICON} />
                Watch a prefix
              </Button>
            )}
          </div>
        )}
      </header>

      {!overview ? (
        <RoutingSkeleton />
      ) : !overview.enabled ? (
        <Intro onTurnOn={onTurnOn} />
      ) : (
        <>
          <div className={HEAD}>
            <div className="hidden @lg/main:block">
              <SegmentedControl label="Routing section" value={section} onValueChange={setSection} options={sections} />
            </div>
            <select className={FIELD + ' w-full @lg/main:hidden'} aria-label="Routing section" value={section} onChange={e => setSection(e.target.value)}>
              {sections.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
            {section !== 'networks' && prefixes.length > 0 && (
              <div className="flex max-w-full flex-wrap gap-2">
                {section !== 'events' && <select className={FIELD} value={family} onChange={e => setFamily(e.target.value)} aria-label="IP version">
                  <option value="">IPv4 + IPv6</option><option value="4">IPv4</option><option value="6">IPv6</option>
                </select>}
                <select disabled={section !== 'events' && !visible.length} className={FIELD + ' font-mono'} aria-label="Focus prefix" value={section === 'events' ? (prefixes.some(p => p.id === selected) ? selected : '') : active?.id ?? ''} onChange={e => setSelected(e.target.value)}>
                  {section !== 'events' && !visible.length && <option value="">No prefixes</option>}
                  {section === 'events' && <option value="">All prefixes</option>}
                  {(section === 'events' ? prefixes : visible).map(p => <option key={p.id} value={p.id}>{p.prefix}</option>)}
                </select>
              </div>
            )}
          </div>

          {section === 'networks' && <NetworkExplorer overview={overview} checks={checks} onOpen={onOpenPrefix} onManage={readOnly ? undefined : () => setSettingNetwork(true)} />}
          {section === 'events' && <EventFeed id={prefixes.some(p => p.id === selected) ? selected : ''} onOpen={onOpenPrefix} />}
          {(section === 'paths' || section === 'probes') && (active ? (
            <PrefixPage key={active.id} id={active.id} embedded={section} readOnly={readOnly} targets={targets}
              onBack={() => setSection('overview')} onSelectTarget={onSelectTarget} reportError={reportError} />
          ) : <p className={PANEL}>No watched prefixes for this address family.</p>)}

          {section === 'overview' && <>
          <div className="grid grid-cols-2 gap-3 @2xl/main:gap-4 @5xl/main:grid-cols-4">
            <MetricCard label="Watched prefixes" value={overview.prefixes.length} context={learning ? learning + ' learning' : 'Monitored by RIPE RIS'} />
            <MetricCard label="Normal" value={overview.prefixes.length - attention.length - learning} context="Routes match baseline" />
            <MetricCard label="Needs attention" value={attention.length} context="Unexpected route changes" />
            <MetricCard label="Probe ASNs" value={new Set(networks.flatMap(point => point.asns)).size} context={probes.length + ' selected probe' + (probes.length === 1 ? '' : 's')} />
          </div>

          {attention.length > 0 && <section className={PANEL}>
            <h2 className="text-sm font-medium">Active routing incidents</h2>
            {attention.map(p => <button type="button" key={p.id} onClick={() => onOpenPrefix(p.id)} className="mt-3 flex w-full cursor-pointer flex-wrap items-center gap-3 text-left text-sm">
              <Badge tone={STATE_TONE[p.status.state]}>{STATE_LABEL[p.status.state]}</Badge>
              <span className="font-mono">{p.prefix}</span>
              <span className={NOTE}>{p.status.reasons[0]}</span>
            </button>)}
          </section>}
          {prefixes.length > 0 && <div className="grid gap-4 @5xl/main:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
            {active ? <VisibilityHistory prefix={active} /> : <p className={PANEL}>No watched prefixes for this address family.</p>}
            <section className={PANEL}>
              <h2 className="text-sm font-medium">Address families</h2>
              <p className={NOTE}>All watched prefixes &middot; Select to filter</p>
              {['4', '6'].map(version => {
                const rows = prefixes.filter(p => p.prefix.includes(':') === (version === '6'))
                const total = rows.reduce((n, p) => n + p.status.visibility.total, 0)
                const seen = rows.reduce((n, p) => n + p.status.visibility.seen, 0)
                const incidents = rows.filter(p => attention.includes(p)).length
                return <button type="button" key={version} onClick={() => setFamily(family === version ? '' : version)} aria-pressed={family === version}
                  className="mt-3 block w-full cursor-pointer rounded-2xl border border-border p-4 text-left hover:bg-muted aria-pressed:border-primary">
                  <span className={HEAD + ' text-sm font-medium'}>IPv{version}<span>{total ? (100 * seen / total).toFixed(1) + '%' : '\u2014'}</span></span>
                  <div className="my-3 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: total ? 100 * seen / total + '%' : 0 }} /></div>
                  <span className={NOTE}>{rows.length ? rows.length + ' watched \u00b7 ' + incidents + ' need attention' : 'No watched prefixes'}</span>
                </button>
              })}
              <p className={NOTE + ' mt-3'}>RPKI &middot; {checks?.length === 0 ? 'No current origin' : checks ? checks.filter(c => c.status === 'valid').length + ' valid / ' + checks.filter(c => c.status.startsWith('invalid')).length + ' invalid / ' + checks.filter(c => c.status === 'unknown').length + ' no ROA' + (checks.some(c => c.status === 'unavailable') ? ' / incomplete' : '') : checks === null ? 'RPKI unavailable' : 'Awaiting RPKI'}</p>
            </section>
          </div>}

          <section className={PANEL}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-medium">Probe networks</h2>
              {!readOnly && <Button variant="secondary" size="sm" onClick={() => setSettingNetwork(true)}><Settings {...ICON} />Manage probes</Button>}
            </div>
            <div className="grid gap-3 @2xl/main:grid-cols-2 @5xl/main:grid-cols-3">
              {networks.map(point => (
                <div key={point.id} className="flex min-w-0 items-center gap-3 rounded-2xl border border-border bg-background/40 p-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    {point.id === overview.local.id ? <Server {...ICON} /> : <RadioTower {...ICON} />}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{point.name}</p>
                    <p className="mt-1 break-words text-xs text-muted-foreground">
                      {point.asns.map(asn => <span key={asn} className="mr-2 inline-block"><span className="font-mono text-primary">AS{asn}</span> {overview.asNames[asn] ?? (point.detectedAsn === asn ? point.network : '')}</span>)}
                      {!point.asns.length && 'Waiting for a public address or trace'}
                      {point.id === overview.local.id && overview.homeAsns.length > 0 && 'Manual'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {visible.length > 0 ? (
            <section className="overflow-hidden rounded-3xl border border-border bg-card text-foreground">
              <h2 className="px-4 py-4 text-sm font-medium @2xl/main:px-6">Watched prefixes</h2>
              <div className="hidden grid-cols-[minmax(0,1.6fr)_9rem_minmax(0,1fr)_10rem_1rem] gap-4 bg-muted/40 px-6 py-2 text-xs text-muted-foreground @5xl/main:grid">
                <span>Prefix / Origin</span><span>Status / Last change</span><span>Peer visibility</span><span className="text-center">By region</span>
              </div>
              <div className="divide-y divide-border">
                {[...visible.filter(each => attention.includes(each)), ...visible.filter(each => !attention.includes(each))].map(prefix => (
                  <PrefixRow handovers={handovers} checks={checks} key={prefix.id} prefix={prefix} names={overview.asNames} now={fetchedAt} onOpen={() => onOpenPrefix(prefix.id)} />
                ))}
              </div>
            </section>
          ) : prefixes.length ? null : (
            <section className={`${PANEL} flex justify-center`}>
              <EmptyScreen
                art="routing"
                title="Nothing watched yet"
                description={readOnly
                  ? 'An admin or editor can watch a prefix. Until then there are no routes to show.'
                  : "Add a server's IP address or one of your prefixes to see how the rest of the internet reaches it."}
                guide="/docs/bgp-monitoring"
                action={
                  readOnly ? undefined : (
                    <Button onClick={() => setAdding(true)}>
                      <Plus {...ICON} />
                      Watch a prefix
                    </Button>
                  )
                }
              />
            </section>
          )}

          {active && <EventFeed compact id={active.id} onOpen={onOpenPrefix} />}
          <Tooltip content={SOURCE_NOTE}>
            <p className="inline-flex cursor-default items-center gap-1.5 text-xs text-muted-foreground">
              <Database size={12} strokeWidth={1.75} aria-hidden="true" />
              Peer visibility is the share of RIPE RIS peers reporting a route.
            </p>
          </Tooltip>

          </>}
          {!readOnly && (
            <AddPrefixDialog
              open={adding}
              onOpenChange={setAdding}
              onAdded={() => void reload()}
              targets={targets}
              groupOrders={groupOrders}
              watched={overview.prefixes.map(each => each.prefix)}
            />
          )}
          {!readOnly && settingNetwork && (
            <NetworkDialog open onOpenChange={setSettingNetwork} asns={overview.homeAsns} local={overview.local} agents={overview.agents} onSaved={() => void reload()} />
          )}
        </>
      )}
    </div>
  )
}
