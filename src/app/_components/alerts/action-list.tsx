'use client'

import { useState } from 'react'
import { ArrowDown, ArrowUp, Bell, BellRing, FileText, Plus, Route, Send, X } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { ConfirmMorph } from '@/components/arc/confirm-morph/confirm-morph'
import { DropdownMenu, type DropdownItem } from '@/components/arc/dropdown-menu/dropdown-menu'
import { Input } from '@/components/arc/input/input'
import { NumberField } from '@/components/arc/number-field/number-field'
import { Textarea } from '@/components/arc/textarea/textarea'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { useToast } from '@/components/notifications'
import { parseNotifyUrls } from '@/lib/alerts/delivery'
import { MAX_ACTIONS, MAX_ESCALATIONS } from '@/lib/alerts/actions'
import { renderTemplate, SAMPLE_VALUES, TEMPLATE_PLACEHOLDERS } from '@/lib/alerts/template'
import type { AlertAction } from '@/types/alert-rules'
import type { AlertMetric } from '@/types/probe'
import {
  DEFAULT_TRACE_COOLDOWN_MINUTES,
  DEFAULT_TRACE_KEEP_COUNT,
  DEFAULT_TRACE_KEEP_DAYS,
  MAX_TRACE_COOLDOWN_MINUTES,
  MAX_TRACE_KEEP_COUNT,
  MAX_TRACE_KEEP_DAYS,
} from '@/types/probe'

const ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const
const APPRISE_SERVICES = 'https://appriseit.com/services/'
/** What a test sent from the form is worded as, and which alert's redacted URLs it may restore. */
export interface TestContext {
  alertId?: string
  metric: AlertMetric
  threshold: number
}

const MONO = { fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }

/** An action as the form edits it: URLs are the text of a box, a repeat is a switch and a number. */
export type ActionDraft = { key: number } & (
  | { type: 'notify'; text: string; onClear: boolean; repeat: boolean; repeatMinutes: number }
  | { type: 'escalate'; text: string; afterMinutes: number }
  | { type: 'trace'; cooldownMinutes: number; keepCount: number; keepDays: number }
  | { type: 'message'; title: string; body: string }
)

let nextKey = 1

export function draftOf(action: AlertAction): ActionDraft {
  const key = nextKey++
  switch (action.type) {
    case 'notify':
      return { key, type: 'notify', text: action.urls.join('\n'), onClear: action.onClear !== false, repeat: !!action.repeatMinutes, repeatMinutes: action.repeatMinutes ?? 60 }
    case 'escalate':
      return { key, type: 'escalate', text: action.urls.join('\n'), afterMinutes: action.afterMinutes }
    case 'trace':
      return { key, type: 'trace', cooldownMinutes: action.cooldownMinutes, keepCount: action.keepCount, keepDays: action.keepDays }
    case 'message':
      return { key, type: 'message', title: action.title ?? '', body: action.body ?? '' }
  }
}

export function newDraft(type: AlertAction['type']): ActionDraft {
  const key = nextKey++
  switch (type) {
    case 'notify':
      return { key, type, text: '', onClear: true, repeat: false, repeatMinutes: 60 }
    case 'escalate':
      return { key, type, text: '', afterMinutes: 30 }
    case 'trace':
      return { key, type, cooldownMinutes: DEFAULT_TRACE_COOLDOWN_MINUTES, keepCount: DEFAULT_TRACE_KEEP_COUNT, keepDays: DEFAULT_TRACE_KEEP_DAYS }
    case 'message':
      return { key, type, title: '', body: '' }
  }
}

/** The actions an alert has, as drafts. An alert with none stored is its URLs, and a trace if it traces. */
export function draftsOf(alert: { actions?: AlertAction[]; notifyUrls: string[]; traceOnFire: boolean; traceCooldownMinutes: number; traceKeepCount: number; traceKeepDays: number }): ActionDraft[] {
  if (alert.actions) return alert.actions.map(draftOf)
  const actions: AlertAction[] = []
  if (alert.notifyUrls.length > 0) actions.push({ type: 'notify', urls: alert.notifyUrls })
  if (alert.traceOnFire) actions.push({ type: 'trace', cooldownMinutes: alert.traceCooldownMinutes, keepCount: alert.traceKeepCount, keepDays: alert.traceKeepDays })
  return actions.map(draftOf)
}

/** What the drafts mean, or the first thing wrong with them. */
export function actionsOfDrafts(drafts: ActionDraft[], traceable: boolean): { actions: AlertAction[]; problem: string | null } {
  const actions: AlertAction[] = []
  let problem: string | null = null
  for (const draft of drafts) {
    switch (draft.type) {
      case 'notify': {
        const urls = parseNotifyUrls(draft.text)
        if (!urls) problem ??= 'Each notification URL must be an Apprise URL, such as discord://… or mailto://…, on a line of its own.'
        else {
          if (draft.repeat && (!Number.isInteger(draft.repeatMinutes) || draft.repeatMinutes < 1)) problem ??= 'Repeat after a whole number of minutes, one or more.'
          actions.push({ type: 'notify', urls: urls ?? [], ...(draft.onClear ? {} : { onClear: false }), ...(draft.repeat ? { repeatMinutes: draft.repeatMinutes } : {}) })
        }
        break
      }
      case 'escalate': {
        const urls = parseNotifyUrls(draft.text)
        if (!urls || urls.length === 0) problem ??= 'An escalation needs at least one Apprise URL to notify, on a line of its own.'
        else {
          if (!Number.isInteger(draft.afterMinutes) || draft.afterMinutes < 1) problem ??= 'Escalate after a whole number of minutes, one or more.'
          actions.push({ type: 'escalate', afterMinutes: draft.afterMinutes, urls })
        }
        break
      }
      case 'trace':
        if (!traceable) break
        if (!Number.isInteger(draft.cooldownMinutes) || draft.cooldownMinutes < 1 || draft.cooldownMinutes > MAX_TRACE_COOLDOWN_MINUTES) problem ??= `The wait between traces must be from 1 to ${MAX_TRACE_COOLDOWN_MINUTES} minutes.`
        if (!Number.isInteger(draft.keepCount) || draft.keepCount < 1 || draft.keepCount > MAX_TRACE_KEEP_COUNT) problem ??= `Keep between 1 and ${MAX_TRACE_KEEP_COUNT} routes.`
        if (!Number.isInteger(draft.keepDays) || draft.keepDays < 1 || draft.keepDays > MAX_TRACE_KEEP_DAYS) problem ??= `Keep routes for between 1 and ${MAX_TRACE_KEEP_DAYS} days.`
        actions.push({ type: 'trace', cooldownMinutes: draft.cooldownMinutes, keepCount: draft.keepCount, keepDays: draft.keepDays })
        break
      case 'message':
        if (draft.title.trim() || draft.body.trim()) actions.push({ type: 'message', ...(draft.title.trim() ? { title: draft.title.trim() } : {}), ...(draft.body.trim() ? { body: draft.body.trim() } : {}) })
        break
    }
  }
  return { actions, problem }
}

const TITLES = { notify: 'Notify', escalate: 'Escalate', trace: 'Trace the route', message: 'Custom message' } as const
const ICONS = { notify: Bell, escalate: BellRing, trace: Route, message: FileText } as const

function UrlBox({ id, label, text, onChange, invalid, placeholder }: { id: string; label: string; text: string; onChange: (text: string) => void; invalid: boolean; placeholder: string }) {
  return (
    <Textarea
      id={id}
      label={label}
      rows={3}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      placeholder={placeholder}
      value={text}
      onChange={event => onChange(event.target.value)}
      error={invalid ? 'Each line must be one Apprise URL, such as discord://… or mailto://….' : undefined}
      style={MONO}
    />
  )
}

function ActionCard({
  draft,
  first,
  last,
  onChange,
  onMove,
  onRemove,
  onPurgeTraces,
  saving,
  testContext,
}: {
  draft: ActionDraft
  first: boolean
  last: boolean
  onChange: (draft: ActionDraft) => void
  onMove: (by: -1 | 1) => void
  onRemove: () => void
  onPurgeTraces?: () => Promise<void>
  saving: boolean
  testContext?: TestContext
}) {
  const { notify, reportError } = useToast()
  const [testing, setTesting] = useState(false)
  const hasUrls = draft.type === 'notify' && (parseNotifyUrls(draft.text)?.length ?? 0) > 0
  const sendTest = async () => {
    if (draft.type !== 'notify') return
    setTesting(true)
    try {
      const response = await fetch('/api/alerts/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notifyUrls: parseNotifyUrls(draft.text) ?? [], ...testContext }),
      })
      const result = await response.json().catch(() => ({}))
      if (response.ok && result.ok) notify({ tone: 'success', title: 'Test sent', detail: 'Check wherever these notification URLs deliver to.' })
      else reportError('The test was not delivered', result.detail ?? result.error ?? `Server responded ${response.status}`)
    } catch (error) {
      reportError('The test was not delivered', error)
    } finally {
      setTesting(false)
    }
  }
  const Icon = ICONS[draft.type]
  const id = `alert-action-${draft.key}`
  return (
    <li className="space-y-4 rounded-2xl border border-border bg-background p-3 @2xl/main:p-4">
      <div className="flex items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><Icon {...ICON} /></span>
        <h3 className="min-w-0 flex-1 text-sm font-medium text-foreground">{TITLES[draft.type]}</h3>
        <Tooltip content="Move up"><Button type="button" variant="ghost" size="sm" disabled={first} onClick={() => onMove(-1)} aria-label={`Move ${TITLES[draft.type]} up`}><ArrowUp {...ICON} /></Button></Tooltip>
        <Tooltip content="Move down"><Button type="button" variant="ghost" size="sm" disabled={last} onClick={() => onMove(1)} aria-label={`Move ${TITLES[draft.type]} down`}><ArrowDown {...ICON} /></Button></Tooltip>
        <Tooltip content="Remove"><Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Remove ${TITLES[draft.type]}`}><X {...ICON} /></Button></Tooltip>
      </div>

      {draft.type === 'notify' && (
        <div className="space-y-3 text-foreground">
          <UrlBox id={`${id}-urls`} label="Notification URLs" text={draft.text} onChange={text => onChange({ ...draft, text })} invalid={parseNotifyUrls(draft.text) === null} placeholder={'discord://webhook_id/webhook_token\nmailto://user:password@example.net'} />
          <p className="text-xs text-muted-foreground">
            One <a href={APPRISE_SERVICES} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">Apprise URL</a> to a line. Sent when it fires. A web hook is json:// or jsons://.
          </p>
          <div>
            <Button type="button" variant="secondary" size="sm" loading={testing} disabled={!hasUrls} onClick={() => void sendTest()}>
              <Send {...ICON} />
              Send test
            </Button>
          </div>
          <Checkbox label="Also send when it clears" description={hasUrls ? undefined : 'Add a notification URL first.'} disabled={!hasUrls} checked={draft.onClear} onCheckedChange={on => onChange({ ...draft, onClear: on === true })} />
          <Checkbox label="Repeat while it is still firing" description={hasUrls ? undefined : 'Add a notification URL first.'} disabled={!hasUrls} checked={draft.repeat} onCheckedChange={on => onChange({ ...draft, repeat: on === true })} />
          {draft.repeat && hasUrls && (
            <div className="max-w-xs"><NumberField label="Repeat every" suffix=" minutes" min={1} max={10080} value={draft.repeatMinutes} onValueChange={value => onChange({ ...draft, repeatMinutes: value })} /></div>
          )}
        </div>
      )}

      {draft.type === 'escalate' && (
        <div className="space-y-3 text-foreground">
          <div className="max-w-xs"><NumberField label="If still firing after" suffix=" minutes" min={1} max={10080} value={draft.afterMinutes} onValueChange={value => onChange({ ...draft, afterMinutes: value })} /></div>
          <UrlBox id={`${id}-urls`} label="Also notify" text={draft.text} onChange={text => onChange({ ...draft, text })} invalid={parseNotifyUrls(draft.text) === null} placeholder="mailto://oncall@example.net" />
          <p className="text-xs text-muted-foreground">Sent once per spell of trouble, and told when it clears.</p>
        </div>
      )}

      {draft.type === 'trace' && (
        <div className="space-y-3 text-foreground">
          <div className="grid items-start gap-4 sm:grid-cols-3">
            <NumberField label="Then wait at least" suffix=" minutes" min={1} max={MAX_TRACE_COOLDOWN_MINUTES} step={5} value={draft.cooldownMinutes} onValueChange={value => onChange({ ...draft, cooldownMinutes: value })} />
            <NumberField label="Keep the newest" suffix=" routes" min={1} max={MAX_TRACE_KEEP_COUNT} value={draft.keepCount} onValueChange={value => onChange({ ...draft, keepCount: value })} />
            <NumberField label="Delete them after" suffix=" days" min={1} max={MAX_TRACE_KEEP_DAYS} value={draft.keepDays} onValueChange={value => onChange({ ...draft, keepDays: value })} />
          </div>
          <p className="text-xs text-muted-foreground">Records the path hop by hop the moment it fires. It appears under Route on the monitor.</p>
          {onPurgeTraces && (
            <ConfirmMorph label="Purge saved routes" prompt="Delete the routes this alert saved?" confirmLabel="Delete" doneLabel="Deleted" disabled={saving} onConfirm={onPurgeTraces} />
          )}
        </div>
      )}

      {draft.type === 'message' && (
        <div className="space-y-3 text-foreground">
          <Input id={`${id}-title`} label="Title" placeholder="{monitor} is {state}" value={draft.title} maxLength={200} onChange={event => onChange({ ...draft, title: event.target.value })} />
          <Textarea id={`${id}-body`} label="Body" rows={4} placeholder="{condition}, now {value}. {probes}. Since {since}." value={draft.body} maxLength={2000} onChange={event => onChange({ ...draft, body: event.target.value })} />
          <p className="text-xs text-muted-foreground">
            Fill in with {TEMPLATE_PLACEHOLDERS.map(name => `{${name}}`).join(', ')}. Left empty, the usual wording is sent.
          </p>
          {(draft.title.trim() || draft.body.trim()) && (
            <div className="rounded-xl border border-border bg-card p-3" aria-live="polite">
              <p className="text-xs text-muted-foreground">Preview</p>
              {draft.title.trim() && <p className="mt-1 text-sm font-medium text-foreground">{renderTemplate(draft.title, SAMPLE_VALUES)}</p>}
              {draft.body.trim() && <p className="mt-1 whitespace-pre-wrap text-sm text-foreground">{renderTemplate(draft.body, SAMPLE_VALUES)}</p>}
            </div>
          )}
        </div>
      )}
    </li>
  )
}

/** What happens when it fires: cards to add, reorder and remove. */
export function ActionList({
  drafts,
  onChange,
  traceable,
  onPurgeTraces,
  saving,
  testContext,
}: {
  drafts: ActionDraft[]
  onChange: (drafts: ActionDraft[]) => void
  traceable: boolean
  onPurgeTraces?: () => Promise<void>
  saving: boolean
  testContext?: TestContext
}) {
  const shown = drafts.filter(draft => draft.type !== 'trace' || traceable)
  const count = (type: AlertAction['type']) => drafts.filter(draft => draft.type === type).length
  const addable: { type: AlertAction['type']; hint: string }[] = [
    { type: 'notify', hint: 'Tell Discord, email and the rest' },
    { type: 'escalate', hint: 'Tell others if it goes unanswered' },
    ...(traceable ? [{ type: 'trace' as const, hint: 'Record the route when it fires' }] : []),
    { type: 'message', hint: 'Word the notification yourself' },
  ]
  const items: DropdownItem[] = addable.map(each => {
    const full = each.type === 'escalate' ? count('escalate') >= MAX_ESCALATIONS : count(each.type) >= 1
    const Icon = ICONS[each.type]
    return { label: TITLES[each.type], icon: <Icon {...ICON} />, disabled: full || drafts.length >= MAX_ACTIONS, trailing: <span className="text-xs text-muted-foreground">{full ? 'Added' : ''}</span>, onSelect: () => onChange([...drafts, newDraft(each.type)]) }
  })

  const move = (key: number, by: -1 | 1) => {
    const at = drafts.findIndex(draft => draft.key === key)
    const to = at + by
    if (at < 0 || to < 0 || to >= drafts.length) return
    const next = [...drafts]
    ;[next[at], next[to]] = [next[to], next[at]]
    onChange(next)
  }

  return (
    <div className="space-y-3">
      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">Nothing is sent. A firing alert still shows here and is counted on the Alerts button in the sidebar.</p>
      ) : (
        <ul className="space-y-3">
          {shown.map((draft, index) => (
            <ActionCard
              key={draft.key}
              draft={draft}
              first={index === 0}
              last={index === shown.length - 1}
              saving={saving}
              testContext={testContext}
              onPurgeTraces={onPurgeTraces}
              onChange={next => onChange(drafts.map(each => (each.key === draft.key ? next : each)))}
              onMove={by => move(draft.key, by)}
              onRemove={() => onChange(drafts.filter(each => each.key !== draft.key))}
            />
          ))}
        </ul>
      )}
      <DropdownMenu
        label="Add action"
        items={items}
        align="start"
        trigger={
          <Button type="button" variant="secondary" size="sm">
            <Plus {...ICON} />
            Add action
          </Button>
        }
      />
    </div>
  )
}
