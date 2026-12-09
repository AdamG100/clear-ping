'use client'

import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { DnsRecordType, DnsResolver, IpVersion, ProbeConfig, ProbeType, Target, GameQuery } from '@/types/probe'
import { LOCAL_PROBE, DEFAULT_LOCAL_PROBE_NAME, type ProbeAgentSummary, type ProbeId } from '@/types/probe-agent'
import { ProbeChecklist, probeSummaries } from './probe-checklist'
import { probeIdsOf, sameProbes } from '@/lib/targets/probes'
import { Alert } from '@/components/arc/alert/alert'
import { Badge } from '@/components/arc/badge/badge'
import { Button } from '@/components/arc/button/button'
import { MONITOR_KIND_INFO, type MonitorKind } from '@/lib/targets/kinds'
import { KIND_ICON } from '../monitors/kind-icon'
import { Dialog, DialogContent } from '@/components/arc/dialog/dialog'
import { Input } from '@/components/arc/input/input'
import { Textarea } from '@/components/arc/textarea/textarea'
import { RadioCards } from '@/components/arc/radio-cards/radio-cards'
import { SegmentedField } from '@/components/segmented-field'
import { Select } from '@/components/arc/select/select'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { addressFamilyFor, classifyHost, isDualStack, isWellKnownResolver, targetTypeFor } from '@/lib/probes/host'
import { groupLabel, joinGroupPath } from '@/lib/targets/group-path'
import { describeProbe } from '@/lib/probes/labels'
import {
  countsPackets,
  dnsQueryNameFor,
  DEFAULT_PING_PACKETS,
  DNS_RECORD_TYPES,
  isAddressRecord,
  isPort,
  MAX_PING_PACKETS,
  nameRecordType,
  parseAddressInput,
  targetAddressLabel,
  GAME_QUERIES,
  GAME_QUERY_INFO,
  validateProbeConfig,
} from '@/lib/probes/config'
import { DualStackBadge, Ipv6Badge, TypeBadge } from './target-badges'
import { ResolverList } from './resolver-list'
import { BlacklistFields, blacklistConfigFrom, blacklistDraftFrom, type BlacklistDraft } from './blacklist-settings'
import { parseBlacklistTarget, summariseAddresses } from '@/lib/probes/blacklist/address'
import { RequestFields, requestConfigFrom, requestDraftFrom, requestProblem, type RequestDraft } from './request-settings'
import { CalendarClock, Gamepad2, ShieldAlert, Globe, HeartPulse, Network, Pause, Plug, Router, ShieldCheck, Trash2, Wifi } from 'lucide-react'
import { STARTTLS_LABEL, STARTTLS_PORT, STARTTLS_PROTOCOLS, type StartTlsProtocol } from '@/lib/probes/ssl/starttls'
import { hasOwnCadence, runsHereOnly } from '@/lib/targets/cadence'
import { DEFAULT_HEARTBEAT_GRACE, DEFAULT_HEARTBEAT_PERIOD, formatDuration } from '@/lib/heartbeat/timing'
import { Masked } from '../privacy/masked'
import { DEFAULT_BLACKLIST_HOURS } from '@/lib/probes/blacklist/cadence'

/**
 * The add and edit forms, which are the same form, and asking before a
 * target is deleted.
 *
 * They used to be two hand-kept copies of every field, so each new probe
 * setting had to be added, and kept in step, twice.
 */

// ─── Form state ─────────────────────────────────────────────────────────────

/**
 * Probe settings as they sit in the inputs: text, including half-typed text
 * that is not yet a valid number. Turned into a `ProbeConfig` only to be
 * checked and saved.
 */
interface ConfigDraft {
  packets: string
  port: string
  gameQuery: GameQuery
  scheme: 'http' | 'https'
  path: string
  expectedStatus: string
  keyword: string
  queryName: string
  recordType: DnsRecordType
  expectedAnswer: string
  /** http: made as an API monitor, which sends a request of its own and checks the JSON it answers. */
  api: boolean
  /** heartbeat: how often the job runs and how long past that it may be, in seconds. */
  period: number
  grace: number
  /** ssl: the mail protocol to start TLS in, or none for a port that is TLS from the first byte. */
  starttls: StartTlsProtocol | 'none'
  request: RequestDraft
  /** Empty for the system resolver alone. A row may be half typed, like any other field. */
  resolvers: DnsResolver[]
  /** blacklist: how often, which lists, which DNS server and the DQS key. */
  blacklist: BlacklistDraft
}

function draftFrom(config: ProbeConfig = {}): ConfigDraft {
  return {
    packets: config.packets ? String(config.packets) : '',
    port: config.port ? String(config.port) : '',
    gameQuery: config.gameQuery ?? 'source',
    scheme: config.scheme ?? 'https',
    path: config.path ?? '/',
    expectedStatus: config.expectedStatus ? String(config.expectedStatus) : '',
    keyword: config.keyword ?? '',
    queryName: config.queryName ?? '',
    recordType: config.recordType ?? 'A',
    expectedAnswer: config.expectedAnswer ?? '',
    api: config.api === true,
    period: config.period ?? DEFAULT_HEARTBEAT_PERIOD,
    grace: config.grace ?? DEFAULT_HEARTBEAT_GRACE,
    starttls: config.starttls ?? 'none',
    request: requestDraftFrom(config),
    resolvers: config.resolvers ?? [],
    blacklist: blacklistDraftFrom(config),
  }
}

/** Blank means "not set"; anything else must survive as typed so it can be rejected. */
function numberOrUndefined(text: string): number | undefined {
  return text.trim() === '' ? undefined : Number(text)
}

function configFrom(draft: ConfigDraft): Record<string, unknown> {
  return {
    packets: numberOrUndefined(draft.packets),
    port: numberOrUndefined(draft.port),
    gameQuery: draft.gameQuery,
    scheme: draft.scheme,
    path: draft.path,
    expectedStatus: numberOrUndefined(draft.expectedStatus),
    keyword: draft.keyword,
    queryName: draft.queryName,
    recordType: draft.recordType,
    expectedAnswer: draft.expectedAnswer,
    resolvers: draft.resolvers,
    period: draft.period,
    grace: draft.grace,
    starttls: draft.starttls === 'none' ? undefined : draft.starttls,
    ...blacklistConfigFrom(draft.blacklist),
    ...requestConfigFrom(draft.request, draft.api),
  }
}

export interface TargetFormValues {
  name: string
  host: string
  probeType: ProbeType
  ipVersion: IpVersion
  probeConfig: ProbeConfig
  interval: number
  /** Empty for no group. */
  group: string
  /** The probes it is measured from, primary first. */
  probes: ProbeId[]
}

// ─── Probe method ───────────────────────────────────────────────────────────

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * Each method with the question it answers. The names alone only help someone
 * who already knows what ICMP is; the question is what a person actually came
 * with, and all of them are on show at once so they can be told apart.
 */
const PROBE_METHODS: { value: ProbeType; label: string; question: string; icon: typeof Wifi }[] = [
  { value: 'ping', label: 'Ping', question: 'ICMP. Is it up, and how fast does it reply?', icon: Wifi },
  { value: 'arp', label: 'ARP', question: 'Is a device on the same network there, even if it ignores ping?', icon: Router },
  { value: 'tcp', label: 'TCP port', question: 'Is a service accepting connections?', icon: Plug },
  { value: 'game', label: 'Game server', question: 'Is a game server up, and how fast does it answer?', icon: Gamepad2 },
  { value: 'http', label: 'Web page', question: 'HTTP. Does a page load as expected?', icon: Globe },
  { value: 'dns', label: 'DNS lookup', question: 'Is DNS answering correctly?', icon: Network },
  { value: 'domainExpiry', label: 'Domain expiry', question: 'Is the domain registered, and until when?', icon: CalendarClock },
  { value: 'blacklist', label: 'Blacklist', question: 'Is an address or a domain on a spam or abuse blocklist?', icon: ShieldAlert },
  { value: 'ssl', label: 'SSL certificate', question: 'Is the certificate valid, and how long has it got?', icon: ShieldCheck },
  { value: 'heartbeat', label: 'Cron job', question: 'Did a scheduled job run? It calls a URL each time.', icon: HeartPulse },
]

/**
 * How the target is measured. Out in the open rather than under Advanced: it
 * decides what every number on the target's page means.
 */
function ProbeMethodPicker({
  value,
  suggested,
  onChange,
}: {
  value: ProbeType
  /** The method the address itself asked for, marked so the jump to it is explained. */
  suggested: ProbeType | null
  onChange: (probeType: ProbeType) => void
}) {
  return (
    <RadioCards
      aria-label="How to check it"
      value={value}
      onValueChange={next => onChange(next as ProbeType)}
      minColumnWidth={180}
      options={PROBE_METHODS.map(method => ({
        value: method.value,
        label: method.label,
        description: method.question,
        icon: <method.icon {...ICON} />,
        meta: value === method.value && suggested === method.value ? <Badge size="sm" tone="info">Detected</Badge> : undefined,
      }))}
    />
  )
}

/** The kind chosen on the Add monitor page, in a line: its icon and name, and a way back to the cards. */
function ChosenKind({ kind, onChange }: { kind: MonitorKind; onChange?: () => void }) {
  const Icon = KIND_ICON[kind]
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-background px-4 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-surface text-foreground">
        <Icon size={16} strokeWidth={1.75} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 font-medium text-foreground">{MONITOR_KIND_INFO[kind].title}</span>
      {onChange && (
        <Button type="button" variant="ghost" size="sm" onClick={onChange}>
          Change
        </Button>
      )}
    </div>
  )
}

/** What the current address, probe and settings add up to, in a sentence. */
function ProbeSummary({
  host,
  probeType,
  ipVersion,
  summary,
}: {
  host: string
  probeType: ProbeType
  ipVersion: IpVersion
  summary: string
}) {
  return (
    <div className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
      <span className="flex shrink-0 items-center gap-1">
        <TypeBadge type={targetTypeFor(host, probeType)} />
        {isDualStack(host, ipVersion)
          ? <DualStackBadge />
          : addressFamilyFor(host, ipVersion) === 6 && <Ipv6Badge />}
      </span>
      <span className="min-w-0 break-words">{summary}</span>
    </div>
  )
}

/** What a field is for or what it accepts, said under a group of fields. */
function FieldHint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-muted-foreground">{children}</p>
}

// ─── Probe-specific settings ────────────────────────────────────────────────

/** A name's address record, A or AAAA as its IP version has it, as one item of a list. */
const ADDRESS_RECORD = 'address'

/**
 * The settings only the chosen probe has: the fields that appear are the ones
 * that mean something for it.
 */
function ProbeConfigFields({
  idPrefix,
  probeType,
  host,
  ipVersion,
  draft,
  portError,
  attempted,
  onChange,
  onPortBlur,
  madeAsFixed = false,
}: {
  idPrefix: string
  probeType: ProbeType
  host: string
  /** The Add monitor page already asked whether this is a website or an API. */
  madeAsFixed?: boolean
  /** Which of a name's two kinds of address a DNS lookup asks for. */
  ipVersion: IpVersion
  draft: ConfigDraft
  /** Set when a TCP or UDP target's port is missing or wrong and it is time to say so. */
  portError?: string
  /** The form has been submitted once, so what is missing is called out. */
  attempted: boolean
  onChange: (changes: Partial<ConfigDraft>) => void
  onPortBlur: () => void
}) {
  if (countsPackets(probeType)) {
    return (
      <div className="space-y-2">
        <div className="max-w-48">
          <Input
            id={`${idPrefix}-packets`}
            label={probeType === 'arp' ? 'Requests per probe' : 'Packets per probe'}
            inputMode="numeric"
            placeholder={String(DEFAULT_PING_PACKETS)}
            value={draft.packets}
            onChange={e => onChange({ packets: e.target.value })}
          />
        </div>
        <FieldHint>
          Loss is counted in whole packets, so this is how finely it is read: {DEFAULT_PING_PACKETS} gives steps of 5%,
          50 gives 2% and {MAX_PING_PACKETS} gives 1%. More packets take longer, up to a second for each one a failing
          path never answers.
        </FieldHint>
        {probeType === 'arp' && (
          <FieldHint>
            ARP does not cross a router, so the address has to be on the same network as the machine measuring it:
            usually a probe agent on that network, running on Linux. In Docker it needs the host&apos;s network.
            IPv4 only.
          </FieldHint>
        )}
      </div>
    )
  }

  if (probeType === 'domainExpiry') {
    return (
      <FieldHint>
        Asks the registry whether the domain is registered and until when (over RDAP), twice a day. It goes down, and
        says why, if no registration is found or it has run out, and the Domain expires in alert warns before it does.
        Give the domain itself, such as example.com: for a name below one, the domain above it is looked up. Not every
        top-level domain has an RDAP service, and one that has not is shown as one that can&apos;t be looked up, not as
        down.
      </FieldHint>
    )
  }

  if (probeType === 'blacklist') {
    const subject = parseBlacklistTarget(host)
    return (
      <div className="space-y-4">
        <FieldHint>
          Asks public blocklists (DNSBL and URIBL) over DNS whether each address or domain is listed, every few hours
          whatever the interval, and goes down, naming the lists, when any is on one. Give IP addresses, IPv4 ranges
          (192.0.2.0/24 or 192.0.2.1-192.0.2.20) and domain names in the Addresses box, up to 256 in all. Spamhaus refuses
          queries from public resolvers: a Spamhaus DQS key, or a DNS server of your own, lets it answer. A list that
          can&apos;t be asked is shown as that, not as listed.
        </FieldHint>
        <BlacklistFields
          idPrefix={idPrefix}
          kinds={subject.ok ? [...(subject.subject.ips.length > 0 ? ['ip' as const] : []), ...(subject.subject.domains.length > 0 ? ['domain' as const] : [])] : ['ip']}
          draft={draft.blacklist}
          onChange={changes => onChange({ blacklist: { ...draft.blacklist, ...changes } })}
        />
      </div>
    )
  }

  if (probeType === 'ssl') {
    return (
      <div className="space-y-4">
        <div className="grid items-start gap-3 sm:grid-cols-[7rem_1fr]">
          <Input
            id={`${idPrefix}-ssl-port`}
            label="Port"
            inputMode="numeric"
            placeholder="443"
            value={draft.port}
            onChange={e => onChange({ port: e.target.value })}
            onBlur={onPortBlur}
            error={portError}
          />
          <Select
            id={`${idPrefix}-starttls`}
            label="TLS starts"
            value={draft.starttls}
            onValueChange={value => {
              const next = value as StartTlsProtocol | 'none'
              // The usual port for it, unless one was typed.
              onChange({ starttls: next, ...(draft.port.trim() === '' && next !== 'none' ? { port: String(STARTTLS_PORT[next]) } : {}) })
            }}
            options={[
              { value: 'none', label: 'Straight away (HTTPS, SMTPS, IMAPS…)' },
              ...STARTTLS_PROTOCOLS.map(protocol => ({ value: protocol, label: `After STARTTLS: ${STARTTLS_LABEL[protocol]}` })),
            ]}
          />
        </div>
        <FieldHint>
          Fails, and says why, if the certificate is expired, not yet valid, self-signed, from an issuer that is not
          trusted or for another name. It keeps how many days are left, so an alert can warn before it runs out.
        </FieldHint>
      </div>
    )
  }

  if (probeType === 'heartbeat') {
    return (
      <div className="space-y-4">
        <div className="grid items-start gap-3 sm:grid-cols-2">
          <Select
            id={`${idPrefix}-period`}
            label="The job runs"
            value={draft.period.toString()}
            onValueChange={value => onChange({ period: parseInt(value) })}
            options={withCurrent(HEARTBEAT_PERIODS, draft.period).map(seconds => ({ value: seconds.toString(), label: `every ${formatDuration(seconds)}` }))}
          />
          <Select
            id={`${idPrefix}-grace`}
            label="Allow it to be late by"
            value={draft.grace.toString()}
            onValueChange={value => onChange({ grace: parseInt(value) })}
            options={withCurrent(HEARTBEAT_GRACES, draft.grace).map(seconds => ({ value: seconds.toString(), label: seconds === 0 ? 'Not at all' : formatDuration(seconds) }))}
          />
        </div>
        <FieldHint>
          Once the monitor is saved it has a URL of its own. Have the job call it each time it runs, and a run that
          does not arrive within the time above is a down reading, which alerts like any other.
        </FieldHint>
      </div>
    )
  }

  if (probeType === 'tcp') {
    return (
      <div className="max-w-48">
        <Input
          id={`${idPrefix}-port`}
          label="Port"
          inputMode="numeric"
          placeholder="e.g., 443, 22, 5432"
          value={draft.port}
          onChange={e => onChange({ port: e.target.value })}
          onBlur={onPortBlur}
          required
          error={portError}
        />
      </div>
    )
  }

  if (probeType === 'game') {
    const query = GAME_QUERY_INFO[draft.gameQuery]
    return (
      <div className="space-y-4">
        <div className="grid items-start gap-3 sm:grid-cols-[1fr_9rem]">
          <Select
            id={`${idPrefix}-game-query`}
            label="Game"
            value={draft.gameQuery}
            onValueChange={value => onChange({ gameQuery: value as GameQuery })}
            options={GAME_QUERIES.map(value => ({ value, label: GAME_QUERY_INFO[value].label }))}
          />
          <Input
            id={`${idPrefix}-port`}
            label="Port"
            inputMode="numeric"
            placeholder={query.port}
            value={draft.port}
            onChange={e => onChange({ port: e.target.value })}
            onBlur={onPortBlur}
            required
            error={portError}
          />
        </div>
        <FieldHint>
          {query.answers}
          {query.queryPort &&
            ' Use the query port, which for some games is not the one players join on: Rust, ARK and Valheim each have one of their own.'}
        </FieldHint>
        {/* The question most people bring here, answered before they find out the hard way. */}
        {draft.gameQuery !== 'unreachable' && (
          <FieldHint>
            Call of Duty, Valorant, League of Legends? Their servers answer no query: pick {GAME_QUERY_INFO.unreachable.label}.
          </FieldHint>
        )}
      </div>
    )
  }

  if (probeType === 'http') {
    return (
      <div className="space-y-4">
        <SegmentedField
          label="Scheme"
          value={draft.scheme}
          onValueChange={value => onChange({ scheme: value as 'http' | 'https' })}
          options={[
            { value: 'https', label: 'HTTPS' },
            { value: 'http', label: 'HTTP' },
          ]}
        />
        <div className="grid items-start gap-3 sm:grid-cols-[7rem_1fr]">
          <Input
            id={`${idPrefix}-http-port`}
            label="Port"
            inputMode="numeric"
            placeholder={draft.scheme === 'https' ? '443' : '80'}
            value={draft.port}
            onChange={e => onChange({ port: e.target.value })}
          />
          <Input
            id={`${idPrefix}-path`}
            label="Path"
            placeholder="/"
            value={draft.path}
            onChange={e => onChange({ path: e.target.value })}
            style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
          />
        </div>
        <div className="grid items-start gap-3 sm:grid-cols-[9rem_1fr]">
          <Input
            id={`${idPrefix}-status`}
            label="Expect status (optional)"
            inputMode="numeric"
            placeholder="2xx / 3xx"
            value={draft.expectedStatus}
            onChange={e => onChange({ expectedStatus: e.target.value })}
          />
          <Input
            id={`${idPrefix}-keyword`}
            label="Page must contain (optional)"
            placeholder="e.g., Sign in"
            value={draft.keyword}
            onChange={e => onChange({ keyword: e.target.value })}
          />
        </div>
        {!madeAsFixed && <SegmentedField
          label="Made as"
          value={draft.api ? 'api' : 'website'}
          onValueChange={value => onChange({ api: value === 'api' })}
          options={[
            { value: 'website', label: 'Web page' },
            { value: 'api', label: 'API' },
          ]}
        />}
        {draft.api && (
          <RequestFields
            idPrefix={idPrefix}
            draft={draft.request}
            attempted={attempted}
            onChange={changes => onChange({ request: { ...draft.request, ...changes } })}
          />
        )}
      </div>
    )
  }

  // DNS. A server can be asked anything. A name is itself the question, so
  // what is left to say about it is who to ask, and what the answer ought to be.
  const isServer = classifyHost(host) !== 'hostname'
  // Resolvers of its own choosing are asked directly, and so can be asked for
  // any kind of record; the system resolver only ever hands back addresses.
  const choosesRecord = !isServer && draft.resolvers.length > 0

  const expectedAnswer = (
    <Input
      id={`${idPrefix}-answer`}
      label={`${isServer ? 'Answer must include' : choosesRecord ? 'Every answer must include' : 'Must resolve to'} (optional)`}
      placeholder={isServer || choosesRecord ? 'e.g., 203.0.113.10 or mx.example.com' : 'e.g., 203.0.113.10'}
      value={draft.expectedAnswer}
      onChange={e => onChange({ expectedAnswer: e.target.value })}
    />
  )

  const recordType = (
    <Select
      id={`${idPrefix}-record`}
      label="Record"
      value={draft.recordType}
      onValueChange={value => onChange({ recordType: value as DnsRecordType })}
      options={DNS_RECORD_TYPES.map(type => ({ value: type, label: type }))}
    />
  )

  if (!isServer) {
    // A name has an address of each kind, and which is asked for is the IP
    // version's to say, as it is for every other probe. So the two are one
    // choice here, reading as whatever the IP version makes of it.
    const asksForAddress = isAddressRecord(draft.recordType)
    const addressRecord = nameRecordType(draft.recordType, ipVersion)
    const nameRecord = (
      <Select
        id={`${idPrefix}-record`}
        label="Record"
        value={asksForAddress ? ADDRESS_RECORD : draft.recordType}
        onValueChange={value => {
          if (value !== ADDRESS_RECORD) onChange({ recordType: value as DnsRecordType })
          else if (!asksForAddress) onChange({ recordType: 'A' })
        }}
        options={[
          {
            value: ADDRESS_RECORD,
            label: ipVersion === 'both' ? 'A + AAAA' : asksForAddress ? addressRecord : nameRecordType(undefined, ipVersion),
          },
          ...DNS_RECORD_TYPES.filter(type => !isAddressRecord(type)).map(type => ({ value: type, label: type })),
        ]}
      />
    )

    return (
      <div className="space-y-4">
        <ResolverList idPrefix={idPrefix} resolvers={draft.resolvers} onChange={resolvers => onChange({ resolvers })} />
        {choosesRecord ? (
          <>
            <div className="grid items-start gap-3 sm:grid-cols-[9rem_1fr]">
              {nameRecord}
              {expectedAnswer}
            </div>
            {asksForAddress && (
              <FieldHint>
                {ipVersion === 'both'
                  ? 'A is asked for and charted as the IPv4 line, AAAA as the IPv6 line. IP version, below, is what chooses between them.'
                  : `Asks for the ${addressRecord} record. IP version, below, chooses between A and AAAA, or asks for both.`}
              </FieldHint>
            )}
          </>
        ) : (
          expectedAnswer
        )}
      </div>
    )
  }

  // The name to look up is asked for beside the server (see DnsQueryNameField),
  // so what is left here is the kind of record and the answer expected.
  return (
    <div className="space-y-4">
      <div className="grid items-start gap-3 sm:grid-cols-[8rem_1fr]">
        {recordType}
        {expectedAnswer}
      </div>
    </div>
  )
}

/** The name a DNS server is asked about, shown right under the server's address. */
function DnsQueryNameField({ idPrefix, host, value, onChange }: {
  idPrefix: string
  host: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Input
      id={`${idPrefix}-query`}
      label="Name to look up"
      placeholder={dnsQueryNameFor(host)}
      value={value}
      onChange={e => onChange(e.target.value)}
      style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
    />
  )
}

// ─── Shared fields ──────────────────────────────────────────────────────────

const NEW_GROUP = '__custom__'
/** The select cannot hold an empty value, so "no group" needs a name. */
const NO_GROUP = '__none__'

/**
 * Which group the target sits in. A list rather than a row of buttons: with a
 * dozen nested groups the buttons wrapped into a block taller than the rest of
 * the form.
 */
function GroupSelect({
  id,
  group,
  availableGroups,
  onChange,
}: {
  id: string
  group: string
  availableGroups: string[]
  onChange: (group: string) => void
}) {
  return (
    <Select
      id={id}
      label="Group"
      value={group || NO_GROUP}
      onValueChange={value => onChange(value === NO_GROUP ? '' : value)}
      options={[
        { value: NO_GROUP, label: 'No group' },
        ...availableGroups.map(name => ({ value: name, label: groupLabel(name) })),
        { value: NEW_GROUP, label: 'New group…' },
      ]}
    />
  )
}

const IP_VERSION_CHOICES: { value: IpVersion; label: string; hint: string }[] = [
  { value: 'auto', label: 'Automatic', hint: 'Uses whichever address the system prefers, as a browser would.' },
  { value: 'ipv4', label: 'IPv4 only', hint: 'Always probed over IPv4, even where IPv6 is available.' },
  { value: 'ipv6', label: 'IPv6 only', hint: 'Always probed over IPv6. Fails if the name has no IPv6 address.' },
  { value: 'both', label: 'Both', hint: 'Probed over IPv4 and over IPv6 every time, and charted as two lines.' },
]

/**
 * Which address family a target is probed over. The same for every kind of
 * probe, and offered only while there is a choice to make: an IP address
 * belongs to one family already, so for one the control is not there at all.
 */
function IpVersionPicker({
  value,
  onChange,
}: {
  value: IpVersion
  onChange: (ipVersion: IpVersion) => void
}) {
  const selected = IP_VERSION_CHOICES.find(option => option.value === value) ?? IP_VERSION_CHOICES[0]

  return (
    <div className="space-y-2">
      {/* Four labels are wider than a phone: the control scrolls within its own box, not the page. */}
      <div className="max-w-full overflow-x-auto">
        <SegmentedField
          label="IP version"
          value={value}
          onValueChange={next => onChange(next as IpVersion)}
          options={IP_VERSION_CHOICES.map(option => ({ value: option.value, label: option.label }))}
        />
      </div>
      <FieldHint>{selected.hint}</FieldHint>
    </div>
  )
}

const HEARTBEAT_PERIODS = [60, 300, 900, 1800, 3600, 6 * 3600, 12 * 3600, 86_400, 7 * 86_400, 30 * 86_400]
const HEARTBEAT_GRACES = [0, 60, 300, 900, 1800, 3600, 6 * 3600, 86_400]

/** The choices, with the value a monitor already has if it is not one of them. */
function withCurrent(choices: number[], current: number): number[] {
  return choices.includes(current) ? choices : [...choices, current].sort((a, b) => a - b)
}

/** `every` is how the interval reads in the sentence at the foot of the form. */
const INTERVALS = [
  { seconds: 30, label: '30 seconds', every: 'every 30 seconds' },
  { seconds: 60, label: '1 minute', every: 'every minute' },
  { seconds: 120, label: '2 minutes', every: 'every 2 minutes' },
  { seconds: 300, label: '5 minutes', every: 'every 5 minutes' },
  { seconds: 600, label: '10 minutes', every: 'every 10 minutes' },
  { seconds: 1800, label: '30 minutes', every: 'every 30 minutes' },
  { seconds: 3600, label: '1 hour', every: 'every hour' },
]

const RECAP_VERB: Record<ProbeType, string> = {
  ping: 'Pings',
  arp: 'Sends ARP to',
  tcp: 'Connects to',
  game: 'Queries',
  http: 'Requests',
  dns: 'Looks up',
  heartbeat: 'Waits for',
  ssl: 'Checks the certificate of',
  domainExpiry: 'Looks up the registration of',
  blacklist: 'Checks blocklists for',
}

/** The whole target in a line, beside the button that creates it. */
function recapFor(host: string, probeType: ProbeType, config: ProbeConfig, interval: number): string {
  const every = INTERVALS.find(option => option.seconds === interval)?.every ?? `every ${interval} seconds`
  // A DNS probe of a server asks it a question; of a name, it is the question.
  const verb = probeType === 'dns' && classifyHost(host) !== 'hostname' ? 'Queries' : RECAP_VERB[probeType]
  return `${verb} ${targetAddressLabel({ host, probeType, probeConfig: config })} ${every}`
}

function IntervalSelect({
  id,
  value,
  onChange,
}: {
  id: string
  value: number
  onChange: (seconds: number) => void
}) {
  return (
    <Select
      id={id}
      label="Probe every"
      value={value.toString()}
      onValueChange={v => onChange(parseInt(v))}
      options={INTERVALS.map(option => ({ value: option.seconds.toString(), label: option.label }))}
    />
  )
}

// ─── The form ───────────────────────────────────────────────────────────────

export interface TargetFormProps {
  idPrefix: string
  initial: TargetFormValues
  availableGroups: string[]
  submitLabel: string
  onSubmit: (values: TargetFormValues) => void
  onCancel: () => void
  /** The other machines it could be probed from. None, and the question is not asked. */
  probeAgents?: ProbeAgentSummary[]
  /** What the local probe is called. */
  localProbeName?: string
  /** The kind was picked before the form opened, so pasting an address must not change it. */
  kindChosen?: boolean
  /** The kind picked on the Add monitor page: shown as one line with a way back, in place of every method. */
  kind?: MonitorKind
  onChangeKind?: () => void
}

type RequiredField = 'address' | 'port'

/**
 * One question of the form, in a panel tinted with a colour of its own so each
 * is told apart at a glance (never amber, which reads as a warning): its
 * number, what it is and a line about it on the left, its fields on the
 * right, stacked where the page is narrow.
 * Probes is purple, the colour of probe agents wherever they are marked.
 */
function FormSection({ number, tone, title, hint, children }: {
  number: number
  tone: 'neutral' | 'series-1' | 'series-2' | 'series-4'
  title: string
  hint: string
  children: ReactNode
}) {
  const colour = tone === 'neutral' ? 'var(--text-secondary)' : `var(--${tone})`
  return (
    <section
      className="grid gap-4 rounded-2xl border p-4 @2xl/main:p-5 @4xl/main:grid-cols-[15rem_minmax(0,1fr)] @4xl/main:gap-10"
      style={{
        background: `color-mix(in oklab, ${colour} 5%, var(--surface))`,
        borderColor: `color-mix(in oklab, ${colour} 22%, var(--border))`,
      }}
    >
      <div className="space-y-1">
        <h2 className="flex items-center gap-2 text-sm font-medium text-foreground">
          <span
            className="grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-medium tabular-nums"
            style={{ color: colour, background: `color-mix(in oklab, ${colour} 16%, var(--surface))` }}
          >
            {number}
          </span>
          {title}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <div className="min-w-0 max-w-5xl space-y-4">{children}</div>
    </section>
  )
}

/**
 * The form reads top to bottom as the questions someone adding a target has,
 * in the order they have them: what, how, from where, and then the name and
 * schedule, which already hold a sensible answer. Only the first has to be
 * answered, so an address and Enter is a whole target.
 */
export function TargetForm({ idPrefix, initial, availableGroups, submitLabel, onSubmit, onCancel, probeAgents = [], localProbeName = DEFAULT_LOCAL_PROBE_NAME, kindChosen = false, kind, onChangeKind }: TargetFormProps) {
  const initialGroupIsNew = !!initial.group && !availableGroups.includes(initial.group)
  const [probes, setProbes] = useState<ProbeId[]>(initial.probes)
  const summaries = probeSummaries(probeAgents, localProbeName)
  const placeName = (id: ProbeId) => summaries.find(probe => probe.id === id)?.name ?? 'a removed probe agent'

  const [name, setName] = useState(initial.name)
  const [address, setAddress] = useState(initial.host)
  const [probeType, setProbeType] = useState<ProbeType>(initial.probeType)
  // Once the method has been picked by hand, typing more of the address must
  // not quietly switch it back. An existing target's method was picked.
  const [probeChosen, setProbeChosen] = useState(initial.host !== '' || kindChosen)
  // The method the address asked for by being a URL, a host:port or a
  // well-known resolver, so the card it jumped to can say why.
  const [suggested, setSuggested] = useState<ProbeType | null>(null)
  // Set once the part of the address that asked for a method has been moved
  // out of the box. After that the box holds a bare host, which must not be
  // read as a request to go back to ping.
  const [settled, setSettled] = useState(false)
  const [ipVersion, setIpVersion] = useState<IpVersion>(initial.ipVersion)
  const [draft, setDraft] = useState<ConfigDraft>(() => draftFrom(initial.probeConfig))
  const [interval, setInterval] = useState(initial.interval)
  const [group, setGroup] = useState(initialGroupIsNew ? NEW_GROUP : initial.group)
  // A new group is a name and the group it goes inside, picked from a list.
  const [customGroup, setCustomGroup] = useState(initialGroupIsNew ? initial.group : '')
  const [customParent, setCustomParent] = useState('')
  const newGroupPath = joinGroupPath(customParent, customGroup)
  // A required field is only called out once it has been left, or once the
  // form has been submitted: flagging an empty box before anyone has had the
  // chance to type in it is nagging, not help.
  const [touched, setTouched] = useState<Record<RequiredField, boolean>>({ address: false, port: false })
  const [attempted, setAttempted] = useState(false)

  // The address box takes whatever is pasted into it: a bare host, a URL, or
  // host:port. The host is what gets stored; anything else it carried is
  // copied into the settings fields below as it is typed.
  const parsed = parseAddressInput(address)
  const host = parsed.host
  const hostKind = classifyHost(host)
  const isDomain = hostKind === 'hostname'
  // A cron job is called, not measured: no address, no probes, no interval.
  const isCron = probeType === 'heartbeat'
  // A domain is looked up twice a day from here whatever it is told, and a cron job reports in: neither has an interval or a probe to choose.
  const ownCadence = hasOwnCadence(probeType)
  const hereOnly = runsHereOnly(probeType)

  const handleAddressChange = (value: string) => {
    setAddress(value)

    const next = parseAddressInput(value)
    const carried: Partial<ConfigDraft> = {}
    if (next.config.port !== undefined) carried.port = String(next.config.port)
    if (next.config.scheme) carried.scheme = next.config.scheme
    if (next.config.path) carried.path = next.config.path
    if (Object.keys(carried).length > 0) setDraft(current => ({ ...current, ...carried }))

    if (probeChosen) return

    const implied = next.probeType ?? (isWellKnownResolver(next.host) ? 'dns' : null)
    if (implied) {
      setProbeType(implied)
      setSuggested(implied)
    } else if (!settled || value.trim() === '') {
      // An emptied box is a fresh start, whatever was pasted into it before.
      setProbeType('ping')
      setSuggested(null)
      setSettled(false)
    }
  }

  const touch = (field: RequiredField) => setTouched(current => ({ ...current, [field]: true }))

  // Leaving the box reduces it to the host. From then on the port and path
  // live only in their own fields, so there is never a second copy in the
  // address to disagree with them.
  const handleAddressBlur = () => {
    if (address.trim() !== host) setAddress(host)
    if (!probeChosen && parsed.probeType) setSettled(true)
    touch('address')
  }

  const validation = validateProbeConfig(probeType, host, configFrom(draft))
  // A blacklist monitor's address may be a range, which is not a host as the others are.
  const blacklistSubject = probeType === 'blacklist' ? parseBlacklistTarget(host) : null
  const hostValid = blacklistSubject ? blacklistSubject.ok : hostKind !== 'invalid'
  // Half-typed settings describe nothing, except which game query was picked:
  // the sentence under the form should not fall back to another one.
  const config: ProbeConfig = validation.ok ? validation.config : probeType === 'game' ? { gameQuery: draft.gameQuery } : {}
  // A record that is not an address has no IP version to be asked for over:
  // set to both, the same question would be put twice and charted as two lines.
  const asksNoAddress = probeType === 'dns' && draft.resolvers.length > 0 && !isAddressRecord(draft.recordType)
  // ARP has IPv4 alone: a name is looked up as its IPv4 address, so there is nothing to choose.
  const hasIpVersion = isDomain && !asksNoAddress && probeType !== 'arp' && probeType !== 'blacklist'
  const effectiveIpVersion = hasIpVersion ? ipVersion : 'auto'

  // A DNS monitor's address is the DNS server asked when it is an IP address,
  // and the name looked up when it is a hostname, so the label follows what was typed.
  const isDns = probeType === 'dns'
  const dnsServerAsked = isDns && !!host && classifyHost(host) !== 'hostname'

  // What each required field still needs, if anything.
  const needsPort = probeType === 'tcp' || probeType === 'game'
  const problems: Record<RequiredField, string | null> = {
    address: isCron ? null : !host ? 'Enter a hostname, an IP address or a URL.' : !hostValid ? (blacklistSubject && !blacklistSubject.ok ? blacklistSubject.error : 'Not a valid hostname, IPv4 address or IPv6 address.') : null,
    port: !needsPort || isPort(numberOrUndefined(draft.port))
      ? null
      : draft.port.trim() === '' ? `Enter the port to ${probeType === 'game' ? 'query' : 'connect to'}.` : 'The port must be between 1 and 65535.',
  }
  const shown = (field: RequiredField) => (attempted || touched[field] ? problems[field] : null)

  const missing = [
    problems.address && (host ? (isDns ? 'a valid name or DNS server' : 'a valid address') : isDns ? 'a DNS server or a name to look up' : 'an address'),
    problems.port && 'a port',
  ].filter((item): item is string => !!item)

  const headerProblem = probeType === 'http' && draft.api ? requestProblem(draft.request) : null
  const isValid = missing.length === 0 && validation.ok && !headerProblem

  const handleSubmit = () => {
    if (!isValid || !validation.ok) {
      // Say what is wrong and go to it, instead of a button that does nothing.
      setAttempted(true)
      const first = (['address', 'port'] as const).find(field => problems[field])
      if (first) document.getElementById(`${idPrefix}-${first}`)?.focus()
      return
    }

    onSubmit({
      // A target nobody named is called by its address, which is what the
      // name box shows it will be.
      name: name.trim() || (isCron ? 'Cron job' : host),
      // A cron job keeps the name it was made with, or is given one when it is saved.
      host: isCron ? initial.host : host,
      probeType,
      // Only a domain has a choice of family; a literal already fixes its own.
      ipVersion: effectiveIpVersion,
      probeConfig: validation.config,
      interval,
      group: group === NEW_GROUP ? newGroupPath : group,
      probes: hereOnly ? [LOCAL_PROBE] : probes,
    })
  }

  const addressError = shown('address')
  // Nothing to describe until the address is something that can be probed.
  // What is wrong with it is said under the address field.
  const summary = host && !isCron ? describeProbe(host, probeType, effectiveIpVersion, config) : ''
  // A setting that is filled in but wrong. Shown only once the address is
  // fine, and never for the port, which reports under its own field: two
  // messages for one mistake is one too many.
  const settingsError = hostValid && host && !problems.port ? (!validation.ok ? validation.error : attempted ? headerProblem : null) : null
  const recap = isValid && validation.ok ? (probeType === 'domainExpiry' ? `Looks up the registration of ${host} twice a day` : probeType === 'blacklist' ? `Checks the blocklists for ${summariseAddresses(host)} every ${config.checkHours ?? DEFAULT_BLACKLIST_HOURS} hours` : isCron ? `Waits for the job to call every ${formatDuration(config.period ?? DEFAULT_HEARTBEAT_PERIOD)}` : recapFor(host, probeType, config, interval)) : null

  // "New group…" picked: typing goes to the new group's name next. Once the
  // list has closed, which hands focus back to itself first.
  useEffect(() => {
    if (group !== NEW_GROUP) return
    const frame = requestAnimationFrame(() => document.getElementById(`${idPrefix}-new-group`)?.focus())
    return () => cancelAnimationFrame(frame)
  }, [group, idPrefix])

  const addressLabel = !isDns ? 'Address' : !host ? 'DNS server or name to look up' : dnsServerAsked ? 'DNS server' : 'Name to look up'
  const subjectSummary = blacklistSubject?.ok
    ? [
        blacklistSubject.subject.ips.length > 0 ? `${blacklistSubject.subject.ips.length} IP address${blacklistSubject.subject.ips.length === 1 ? '' : 'es'}` : '',
        blacklistSubject.subject.domains.length > 0 ? `${blacklistSubject.subject.domains.length} domain${blacklistSubject.subject.domains.length === 1 ? '' : 's'}` : '',
      ].filter(Boolean).join(' and ')
    : undefined
  const addressField = probeType === 'blacklist' ? (
    <Textarea
      id={`${idPrefix}-address`}
      label="Addresses"
      placeholder="e.g. 192.0.2.10, 198.51.100.0/28, example.net"
      description={subjectSummary ?? 'IP addresses, IPv4 ranges and domains, separated by commas. Up to 256 in all.'}
      rows={3}
      value={address}
      onChange={e => handleAddressChange(e.target.value)}
      onBlur={handleAddressBlur}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
      error={addressError ?? undefined}
      style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
      autoFocus={initial.host === ''}
    />
  ) : (
    <Input
      id={`${idPrefix}-address`}
      label={addressLabel}
      placeholder={isDns ? 'e.g. 192.0.2.53 or example.com' : 'example.com'}
      value={address}
      onChange={e => handleAddressChange(e.target.value)}
      onBlur={handleAddressBlur}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      required
      error={addressError ?? undefined}
      style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
      autoFocus={initial.host === ''}
    />
  )

  const methodSection = (
    <fieldset className="space-y-3">
      <legend className="sr-only">How should it be checked?</legend>
      {kind ? (
        <ChosenKind kind={kind} onChange={onChangeKind} />
      ) : (
        <ProbeMethodPicker
          value={probeType}
          suggested={suggested}
          onChange={value => { setProbeType(value); setProbeChosen(true); setSuggested(null) }}
        />
      )}
      {/* Every method has a setting of its own, ping its packet count. */}
      <div className="space-y-4 rounded-2xl border border-border bg-background p-4">
        <ProbeConfigFields
          idPrefix={idPrefix}
          probeType={probeType}
          host={host}
          ipVersion={isDomain ? ipVersion : 'auto'}
          draft={draft}
          madeAsFixed={!!kind}
          portError={shown('port') ?? undefined}
          attempted={attempted}
          onChange={changes => setDraft(current => ({ ...current, ...changes }))}
          onPortBlur={() => touch('port')}
        />
        {settingsError && <Alert tone="danger" title="A setting is not right">{settingsError}</Alert>}
        {summary && (
          <div className="border-t border-border pt-3">
            <ProbeSummary host={host} probeType={probeType} ipVersion={effectiveIpVersion} summary={summary} />
          </div>
        )}
      </div>
    </fieldset>
  )

  return (
    <form noValidate onSubmit={event => { event.preventDefault(); handleSubmit() }}>
      {/* The questions in the order they come up, each a numbered panel of
          its own colour: what, what to call it, how, and from where. Nothing
          to step through, so an address and Enter is a target. */}
      <div className="space-y-4">
        {!isCron && (
          <FormSection
            number={1}
            tone="neutral"
            title={isDns ? 'DNS server or name' : 'Address'}
            hint={isDns
              ? 'A name such as example.com is looked up with the system resolver, or the resolvers you pick below. A DNS server such as 192.0.2.53 or dns.example.net is asked directly.'
              : "A hostname, an IP address, host:port or a whole URL. A port or path moves into the check's settings."}
          >
            {addressField}
            {dnsServerAsked && (
              <DnsQueryNameField
                idPrefix={idPrefix}
                host={host}
                value={draft.queryName}
                onChange={queryName => setDraft(current => ({ ...current, queryName }))}
              />
            )}
          </FormSection>
        )}

        <FormSection
          number={isCron ? 1 : 2}
          tone="series-4"
          title="Name"
          hint={isCron ? 'Optional. Leave it blank to call it Cron job.' : 'Optional. Leave it blank to use the address.'}
        >
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <Input
              id={`${idPrefix}-name`}
              label="Name"
              placeholder={isCron ? 'e.g. Nightly backup' : host && hostValid ? host : 'e.g. Office router'}
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <GroupSelect
              id={`${idPrefix}-group`}
              group={group}
              availableGroups={availableGroups}
              onChange={next => { setGroup(next); if (next !== NEW_GROUP) { setCustomGroup(''); setCustomParent('') } }}
            />
            {group === NEW_GROUP && (
              <div className="grid items-start gap-4 rounded-2xl border border-border bg-background p-4 sm:col-span-2 sm:grid-cols-2">
                <Input
                  id={`${idPrefix}-new-group`}
                  label="New group's name"
                  required
                  placeholder="e.g. Network"
                  value={customGroup}
                  onChange={e => setCustomGroup(e.target.value)}
                />
                <Select
                  id={`${idPrefix}-new-group-parent`}
                  label="Inside"
                  value={customParent || NO_GROUP}
                  onValueChange={value => setCustomParent(value === NO_GROUP ? '' : value)}
                  options={[
                    { value: NO_GROUP, label: 'Nothing (top level)' },
                    ...availableGroups.map(each => ({ value: each, label: groupLabel(each) })),
                  ]}
                />
                <div className="sm:col-span-2">
                  <FieldHint>
                    {newGroupPath
                      ? <>The monitor goes in <span className="font-medium text-foreground">{groupLabel(newGroupPath)}</span>, a new group made when you save.</>
                      : 'Name the group, and it is made when you save the monitor.'}
                  </FieldHint>
                </div>
              </div>
            )}
          </div>
        </FormSection>

        <FormSection
          number={isCron ? 2 : 3}
          tone="series-1"
          title="Check"
          hint={isCron ? 'A cron job is not measured: it reports in, and a run that does not is a down reading.' : "How it is checked, picked from the address where possible, and how often."}
        >
          {methodSection}
          {!ownCadence && (
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <IntervalSelect id={`${idPrefix}-interval`} value={interval} onChange={setInterval} />
            </div>
          )}
          {!ownCadence && hostKind !== 'ipv4' && hostKind !== 'ipv6' && !asksNoAddress && probeType !== 'arp' && <IpVersionPicker value={ipVersion} onChange={setIpVersion} />}
        </FormSection>

        {/* From where: asked only once there is somewhere besides here. */}
        {probeAgents.length > 0 && !hereOnly && (
          <FormSection number={4} tone="series-2" title="Probes" hint="Readings show the network as each chosen machine sees it. Tick more than one to compare them.">
            <ProbeChecklist idPrefix={idPrefix} probes={summaries} value={probes} onChange={setProbes} />
            {initial.host !== '' && !sameProbes(probes, initial.probes) && (
              <FieldHint>
                Readings before this change stay in their history, under the probe that took them
                ({initial.probes.map(placeName).join(', ')}). From now on they come from {probes.map(placeName).join(', ')}.
              </FieldHint>
            )}
          </FormSection>
        )}
      </div>

      {/* Held at the foot of the page as it scrolls, so the button is on show
          however long the settings above it get. */}
      <div className="sticky bottom-0 -mx-4 -mb-4 mt-6 flex flex-col gap-3 rounded-b-3xl border-t border-border bg-card px-4 py-4 @2xl/main:-mx-6 @2xl/main:-mb-6 @2xl/main:px-6 @5xl/main:flex-row @5xl/main:items-center @5xl/main:justify-between">
        {/* What pressing the button will do, or what is stopping it. */}
        <p
          className={cn('min-w-0 text-xs', attempted && !isValid ? 'text-destructive' : 'text-muted-foreground')}
          role={attempted && !isValid ? 'alert' : undefined}
        >
          {missing.length > 0 ? (
            `Still needed: ${missing.join(', ')}.`
          ) : !validation.ok ? (
            validation.error
          ) : (
            recap && (
              <Tooltip content={recap}>
                <span className="block truncate">{recap}</span>
              </Tooltip>
            )
          )}
        </p>
        {/* Halves of the bar while it is narrow, their own width beside the recap once it is wide. */}
        <div className="flex shrink-0 gap-2 *:flex-1 @5xl/main:*:flex-none">
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          {/* Left enabled while something is missing: pressing it says what,
              where a greyed-out button only says no. */}
          <Button type="submit" aria-disabled={!isValid}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  )
}

// ─── Starting values ────────────────────────────────────────────────────────

export const BLANK_TARGET: TargetFormValues = {
  name: '',
  host: '',
  probeType: 'ping',
  ipVersion: 'auto',
  probeConfig: {},
  interval: 300,
  group: '',
  probes: [LOCAL_PROBE],
}

/** A target as the form holds it. */
export function formValuesOf(target: Target): TargetFormValues {
  return {
    name: target.name,
    host: target.host,
    probeType: target.probeType,
    ipVersion: target.ipVersion ?? 'auto',
    probeConfig: target.probeConfig ?? {},
    interval: target.interval,
    group: target.group || '',
    probes: probeIdsOf(target),
  }
}

// ─── Delete Target Dialog ───────────────────────────────────────────────────

interface DeleteTargetDialogProps {
  /** The target about to be deleted; the dialog is open while this is set. */
  target: Target | null
  onCancel: () => void
  onConfirm: (id: string) => void
  /** Offered as the way out for someone who only wanted the probing to stop. */
  onPause: (target: Target) => void
}

/**
 * Asked before a target is deleted.
 *
 * The delete button sits one icon along from edit and pause on a row a few
 * pixels tall, and what it removes cannot be brought back: the target's whole
 * measurement history goes with it.
 */
export function DeleteTargetDialog({ target, onCancel, onConfirm, onPause }: DeleteTargetDialogProps) {
  return (
    <Dialog open={target !== null} onOpenChange={open => { if (!open) onCancel() }}>
      <DialogContent title="Delete this monitor?" description="It cannot be undone.">
        {target && (
          <div className="space-y-4 text-foreground">
            {/* Which one, plainly: the name, what it is and where it is. */}
            <div className="flex items-center gap-3 rounded-2xl border border-border bg-background p-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 truncate text-sm font-medium"><Masked text value={target.name} /></span>
                  <span className="shrink-0"><TypeBadge type={target.type ?? targetTypeFor(target.host, target.probeType)} /></span>
                </div>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  <Masked text value={targetAddressLabel(target)} />
                  {target.group ? <span className="font-sans"> · in {groupLabel(target.group)}</span> : null}
                </p>
              </div>
            </div>

            <Alert tone="danger" title="Everything recorded for it goes too">
              Its measurement history, its alert rules and its saved routes, and its group if that is left empty.
            </Alert>

            {target.status !== 'paused' && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <p className="text-sm text-muted-foreground">Only want the probing to stop?</p>
                <Button type="button" size="sm" variant="ghost" onClick={() => { onPause(target); onCancel() }}>
                  <Pause size={14} strokeWidth={1.75} aria-hidden="true" />
                  Pause it instead
                </Button>
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              {/* Focused first, so Enter on a dialog opened by accident keeps the target. */}
              <Button type="button" variant="secondary" onClick={onCancel} autoFocus>
                Keep it
              </Button>
              <Button type="button" variant="danger" onClick={() => onConfirm(target.id)}>
                <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                Delete monitor
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
