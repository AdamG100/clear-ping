'use client'

import { Checkbox } from '@/components/arc/checkbox/checkbox'
import { Input } from '@/components/arc/input/input'
import { SegmentedField } from '@/components/segmented-field'
import { minutesOf } from '@/lib/alerts/quiet'
import type { AlertSeverity, QuietHours } from '@/types/alert-rules'

/** Quiet hours as the form keeps them: switched off, or a window and days. */
export interface QuietDraft {
  on: boolean
  from: string
  to: string
  days: number[]
  allowEscalation: boolean
}

export const NO_QUIET: QuietDraft = { on: false, from: '22:00', to: '07:00', days: [], allowEscalation: false }

export function quietDraftOf(quiet: QuietHours | null | undefined): QuietDraft {
  return quiet ? { on: true, from: quiet.from, to: quiet.to, days: quiet.days ?? [], allowEscalation: quiet.allowEscalation === true } : NO_QUIET
}

export function quietOfDraft(draft: QuietDraft): QuietHours | null {
  if (!draft.on) return null
  return { from: draft.from, to: draft.to, ...(draft.days.length > 0 && draft.days.length < 7 ? { days: [...draft.days].sort() } : {}), ...(draft.allowEscalation ? { allowEscalation: true } : {}) }
}

export function quietProblem(draft: QuietDraft): string | null {
  if (!draft.on) return null
  const from = minutesOf(draft.from)
  const to = minutesOf(draft.to)
  if (from === null || to === null) return 'Quiet hours need a start and an end time.'
  if (from === to) return 'Quiet hours must start and end at different times.'
  return null
}

const DAYS = [
  { value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' }, { value: 4, label: 'Thu' },
  { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 0, label: 'Sun' },
]

export function SeverityField({ value, onChange }: { value: AlertSeverity; onChange: (value: AlertSeverity) => void }) {
  return (
    <SegmentedField
      label="Severity"
      value={value}
      onValueChange={next => onChange(next as AlertSeverity)}
      options={[{ value: 'info', label: 'Info' }, { value: 'warning', label: 'Warning' }, { value: 'critical', label: 'Critical' }]}
    />
  )
}

export function QuietHoursField({ draft, onChange }: { draft: QuietDraft; onChange: (draft: QuietDraft) => void }) {
  const set = (changes: Partial<QuietDraft>) => onChange({ ...draft, ...changes })
  return (
    <div className="space-y-3 text-foreground">
      <Checkbox label="Quiet hours" description="Nothing is sent then. It still shows as firing here. Times are in the time zone set under Settings." checked={draft.on} onCheckedChange={on => set({ on: on === true })} />
      {draft.on && (
        <div className="space-y-3">
          <div className="grid max-w-md grid-cols-2 gap-4">
            <Input id="alert-quiet-from" label="From" type="time" value={draft.from} onChange={event => set({ from: event.target.value })} />
            <Input id="alert-quiet-to" label="To" type="time" value={draft.to} onChange={event => set({ to: event.target.value })} />
          </div>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Days it starts on (none ticked is every day)</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {DAYS.map(day => (
                <Checkbox key={day.value} label={day.label} checked={draft.days.includes(day.value)} onCheckedChange={on => set({ days: on === true ? [...draft.days, day.value] : draft.days.filter(each => each !== day.value) })} />
              ))}
            </div>
          </fieldset>
          <Checkbox label="Still send escalations" checked={draft.allowEscalation} onCheckedChange={on => set({ allowEscalation: on === true })} />
        </div>
      )}
    </div>
  )
}
