'use client'

import { Button } from '@/components/arc/button/button'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { Input } from '@/components/arc/input/input'
import { PasswordField } from '@/components/arc/password-field/password-field'
import { Select } from '@/components/arc/select/select'
import { DEFAULT_BLACKLIST_HOURS, MAX_BLACKLIST_HOURS, MIN_BLACKLIST_HOURS } from '@/lib/probes/blacklist/cadence'
import { BLACKLISTS, DEFAULT_BLACKLIST_IDS, isSndsList, type BlacklistKind, type BlacklistList } from '@/lib/probes/blacklist/lists'
import { DQS_KEY_HEADER, hasDqsKey } from '@/lib/probes/blacklist/settings'
import type { ProbeConfig } from '@/types/probe'
import { AddSndsKey } from './snds-key-button'
import { useSndsSetup } from './use-snds'

/**
 * What a blacklist monitor can be told: how often to ask, which lists, which
 * DNS server, and a Spamhaus DQS key. The key is a secret: the page is never
 * sent it, so one that is kept shows blank, and only a key typed here is sent.
 */

export interface BlacklistDraft {
  checkHours: number
  /** Ids of the lists ticked, of both kinds: the form shows the ones that fit the address. */
  lists: string[]
  resolver: string
  dqsKey: string
  /** A key is stored already, which stays unless one is typed or it is removed. */
  dqsStored: boolean
  dqsRemoved: boolean
}

export function blacklistDraftFrom(config: ProbeConfig = {}): BlacklistDraft {
  return {
    checkHours: config.checkHours ?? DEFAULT_BLACKLIST_HOURS,
    lists: config.lists ?? [...DEFAULT_BLACKLIST_IDS],
    resolver: config.resolver ?? '',
    dqsKey: '',
    dqsStored: hasDqsKey(config),
    dqsRemoved: false,
  }
}

/** The settings as the check of them takes it. A key left blank that is stored is sent by name, which keeps it. */
export function blacklistConfigFrom(draft: BlacklistDraft): Record<string, unknown> {
  return {
    checkHours: draft.checkHours,
    lists: draft.lists,
    resolver: draft.resolver,
    ...(draft.dqsKey.trim()
      ? { dqsKey: draft.dqsKey }
      : draft.dqsStored && !draft.dqsRemoved ? { headers: [{ name: DQS_KEY_HEADER }] } : {}),
  }
}

const HOURS = [1, 2, 3, 4, 6, 8, 12, 24]

export function BlacklistFields({
  idPrefix,
  kinds,
  draft,
  onChange,
}: {
  idPrefix: string
  /** What the addresses include: lists of addresses, of domains, or both. */
  kinds: BlacklistKind[]
  draft: BlacklistDraft
  onChange: (changes: Partial<BlacklistDraft>) => void
}) {
  const lists = BLACKLISTS.filter(list => kinds.includes(list.kind))
  const snds = useSndsSetup()
  // Microsoft's lists cannot be asked without a key: shown, but not to be ticked.
  const needsKey = (list: Pick<BlacklistList, 'source'>) => snds.configured === false && isSndsList(list)
  const hours = [...new Set([...HOURS, draft.checkHours])].filter(hour => hour >= MIN_BLACKLIST_HOURS && hour <= MAX_BLACKLIST_HOURS).sort((a, b) => a - b)
  const toggle = (id: string, on: boolean) => onChange({ lists: on ? [...draft.lists, id] : draft.lists.filter(each => each !== id) })

  return (
    <div className="space-y-5 text-foreground">
      <Select
        id={`${idPrefix}-hours`}
        label="Check"
        value={draft.checkHours.toString()}
        onValueChange={value => onChange({ checkHours: parseInt(value) })}
        options={hours.map(hour => ({ value: hour.toString(), label: hour === 1 ? 'every hour' : `every ${hour} hours` }))}
      />

      {kinds.map(kind => {
        const ofKind = lists.filter(list => list.kind === kind)
        const others = draft.lists.filter(id => !ofKind.some(list => list.id === id))
        return (
          <fieldset key={kind} className="space-y-2">
            <legend className="pb-1 text-sm font-medium">{kind === 'domain' ? 'Lists of domains to ask' : 'Lists of addresses to ask'}</legend>
            <div className="grid max-h-64 gap-x-4 gap-y-2 overflow-y-auto sm:grid-cols-2">
              {ofKind.map(list =>
                needsKey(list) ? (
                  <div key={list.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
                    <span className="opacity-60">
                      <Checkbox id={`${idPrefix}-list-${list.id}`} label={list.name} checked={false} disabled onCheckedChange={() => {}} />
                    </span>
                    <span className="text-xs">Key required</span>
                    <AddSndsKey canAdd={snds.canAdd} newTab />
                  </div>
                ) : (
                  <Checkbox
                    key={list.id}
                    id={`${idPrefix}-list-${list.id}`}
                    label={list.name}
                    checked={draft.lists.includes(list.id)}
                    onCheckedChange={checked => toggle(list.id, checked === true)}
                  />
                )
              )}
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ lists: [...others, ...ofKind.filter(list => !needsKey(list)).map(list => list.id)] })}>
                Ask all
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ lists: [...others, ...ofKind.filter(list => list.defaultOn && !needsKey(list)).map(list => list.id)] })}>
                Usual lists
              </Button>
            </div>
          </fieldset>
        )
      })}

      <Input
        id={`${idPrefix}-resolver`}
        label="DNS server to ask through"
        placeholder="Optional, e.g. 192.0.2.53"
        value={draft.resolver}
        onChange={event => onChange({ resolver: event.target.value })}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
      />

      <div className="space-y-2">
        <PasswordField
          id={`${idPrefix}-dqs`}
          label="Spamhaus DQS key"
          placeholder={draft.dqsStored && !draft.dqsRemoved ? 'Leave blank to keep' : 'Optional'}
          description={draft.dqsStored && !draft.dqsRemoved ? 'A key is kept. Type one to replace it.' : undefined}
          value={draft.dqsKey}
          onChange={event => onChange({ dqsKey: event.target.value })}
          autoComplete="off"
          messages={{ showPassword: 'Show the key', hidePassword: 'Hide the key' }}
        />
        {draft.dqsStored && !draft.dqsRemoved && (
          <Button type="button" variant="secondary" size="sm" onClick={() => onChange({ dqsRemoved: true, dqsKey: '' })}>
            Remove the key
          </Button>
        )}
      </div>
    </div>
  )
}
