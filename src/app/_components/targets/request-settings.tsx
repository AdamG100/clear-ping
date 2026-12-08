'use client'

import { Plus, X } from 'lucide-react'
import { Button } from '@/components/arc/button/button'
import { Input } from '@/components/arc/input/input'
import { PasswordField } from '@/components/arc/password-field/password-field'
import { Select } from '@/components/arc/select/select'
import { Textarea } from '@/components/arc/textarea/textarea'
import { Tooltip } from '@/components/arc/tooltip/tooltip'
import { BODY_TYPES, HTTP_METHODS, MAX_HEADERS, methodHasBody } from '@/lib/probes/config'
import { JSON_CHECK_LABEL, JSON_CHECK_OPERATORS, jsonCheckProblem, MAX_JSON_CHECKS } from '@/lib/probes/http/json-check'
import type { HttpMethod, JsonCheck, JsonCheckOperator, ProbeConfig } from '@/types/probe'

/**
 * What an API monitor sends and checks: its method, headers, body and the
 * JSON checks of the answer. The values of headers are secrets: the page is
 * never sent them, so a header that already has one shows it blank, saying
 * it is kept, and only a value typed here is sent to be stored.
 */

export interface HeaderDraft {
  name: string
  value: string
  /** It has a value stored already, which stays unless a new one is typed. */
  stored: boolean
}

export interface RequestDraft {
  method: HttpMethod
  headers: HeaderDraft[]
  body: string
  bodyType: string
  jsonChecks: JsonCheck[]
}

export function requestDraftFrom(config: ProbeConfig = {}): RequestDraft {
  return {
    method: config.method ?? 'GET',
    // Whatever came from the server has its value stored and not sent.
    headers: (config.headers ?? []).map(header => ({ name: header.name, value: '', stored: true })),
    body: config.body ?? '',
    bodyType: config.bodyType ?? BODY_TYPES[0].value,
    jsonChecks: config.jsonChecks ?? [],
  }
}

/** The request as the settings take it. A header left blank that has a stored value is sent without one, which keeps it. */
export function requestConfigFrom(draft: RequestDraft, api: boolean): Record<string, unknown> {
  if (!api) return {}
  return {
    api: true,
    method: draft.method,
    headers: draft.headers.map(header => ({ name: header.name, value: header.value })),
    body: methodHasBody(draft.method) ? draft.body : '',
    bodyType: draft.bodyType,
    jsonChecks: draft.jsonChecks,
  }
}

/** What is wrong with the request that the settings' own check cannot see: a new header with no value. */
export function requestProblem(draft: RequestDraft): string | null {
  const bare = draft.headers.find(header => header.name.trim() !== '' && header.value === '' && !header.stored)
  return bare ? `Give the value of the header ${bare.name.trim()}.` : null
}

export function RequestFields({
  idPrefix,
  draft,
  onChange,
  attempted,
}: {
  idPrefix: string
  draft: RequestDraft
  onChange: (changes: Partial<RequestDraft>) => void
  /** The form has been submitted once, so what is missing is called out. */
  attempted: boolean
}) {
  const setHeader = (index: number, changes: Partial<HeaderDraft>) =>
    onChange({ headers: draft.headers.map((header, at) => (at === index ? { ...header, ...changes } : header)) })
  const setCheck = (index: number, changes: Partial<JsonCheck>) =>
    onChange({ jsonChecks: draft.jsonChecks.map((check, at) => (at === index ? { ...check, ...changes } : check)) })

  return (
    <div className="space-y-5 text-foreground">
      <Select
        id={`${idPrefix}-method`}
        label="Method"
        value={draft.method}
        onValueChange={value => onChange({ method: value as HttpMethod })}
        options={HTTP_METHODS.map(method => ({ value: method, label: method }))}
      />

      <fieldset className="space-y-3">
        <legend className="pb-1 text-sm font-medium">Headers</legend>
        <ul className="space-y-3">
          {draft.headers.map((header, index) => (
            <li key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1.4fr_auto]">
              <Input
                id={`${idPrefix}-header-name-${index}`}
                label="Name"
                placeholder="Authorization"
                value={header.name}
                onChange={event => setHeader(index, { name: event.target.value })}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
              <PasswordField
                id={`${idPrefix}-header-value-${index}`}
                label="Value"
                placeholder={header.stored ? 'Leave blank to keep' : 'Bearer …'}
                description={header.stored ? 'A value is kept for it. Type one to replace it.' : undefined}
                value={header.value}
                onChange={event => setHeader(index, { value: event.target.value })}
                autoComplete="off"
                required={!header.stored}
                messages={{ showPassword: 'Show the value', hidePassword: 'Hide the value' }}
              />
              <Tooltip content="Remove this header">
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={`Remove the header ${header.name || index + 1}`}
                  onClick={() => onChange({ headers: draft.headers.filter((_, at) => at !== index) })}
                >
                  <X size={16} strokeWidth={1.75} aria-hidden="true" />
                </Button>
              </Tooltip>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={draft.headers.length >= MAX_HEADERS}
          onClick={() => onChange({ headers: [...draft.headers, { name: '', value: '', stored: false }] })}
        >
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          Add header
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">
          A value can be a secret, such as an Authorization header or an API key. It is kept where it is never shown again,
          sent in a share link or export, or told to an assistant.
        </p>
      </fieldset>

      {methodHasBody(draft.method) && (
        <fieldset className="space-y-3">
          <legend className="pb-1 text-sm font-medium">Body</legend>
          <Select
            id={`${idPrefix}-body-type`}
            label="Content type"
            value={draft.bodyType}
            onValueChange={value => onChange({ bodyType: value })}
            options={BODY_TYPES.map(type => ({ value: type.value, label: `${type.label} (${type.value})` }))}
          />
          <Textarea
            id={`${idPrefix}-body`}
            label="Request body (optional)"
            value={draft.body}
            onChange={event => onChange({ body: event.target.value })}
            rows={4}
            spellCheck={false}
            style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
          />
          <p className="text-xs leading-relaxed text-muted-foreground">
            The body is stored and shown as written, and goes into exports and shares with the monitor. Put credentials in a header, which is kept apart and hidden, not here.
          </p>
        </fieldset>
      )}

      <fieldset className="space-y-3">
        <legend className="pb-1 text-sm font-medium">Check the JSON it answers</legend>
        <ul className="space-y-3">
          {draft.jsonChecks.map((check, index) => {
            const problem = attempted ? jsonCheckProblem(check) : null
            return (
              <li key={index} className="grid items-end gap-2 sm:grid-cols-[1.4fr_1fr_1fr_auto]">
                <Input
                  id={`${idPrefix}-check-path-${index}`}
                  label="Path"
                  placeholder="data.items[0].status"
                  value={check.path}
                  onChange={event => setCheck(index, { path: event.target.value })}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  error={problem && !check.path.trim() ? problem : undefined}
                  style={{ fontFamily: 'var(--font-plex-mono), ui-monospace, monospace' }}
                />
                <Select
                  id={`${idPrefix}-check-operator-${index}`}
                  label="Must"
                  value={check.operator}
                  onValueChange={value => setCheck(index, { operator: value as JsonCheckOperator })}
                  options={JSON_CHECK_OPERATORS.map(operator => ({ value: operator, label: JSON_CHECK_LABEL[operator].label }))}
                />
                {check.operator === 'exists' ? (
                  <div />
                ) : (
                  <Input
                    id={`${idPrefix}-check-value-${index}`}
                    label="Value"
                    placeholder="ok"
                    value={check.value ?? ''}
                    onChange={event => setCheck(index, { value: event.target.value })}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    error={problem && check.path.trim() ? problem : undefined}
                  />
                )}
                <Tooltip content="Remove this check">
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={`Remove check ${index + 1}`}
                    onClick={() => onChange({ jsonChecks: draft.jsonChecks.filter((_, at) => at !== index) })}
                  >
                    <X size={16} strokeWidth={1.75} aria-hidden="true" />
                  </Button>
                </Tooltip>
              </li>
            )
          })}
        </ul>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={draft.jsonChecks.length >= MAX_JSON_CHECKS}
          onClick={() => onChange({ jsonChecks: [...draft.jsonChecks, { path: '', operator: 'equals', value: '' }] })}
        >
          <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
          Add check
        </Button>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Every check has to hold, or the reading fails and says which did not. A path reads like <code>data.items[0].status</code>.
          {methodHasBody(draft.method) ? ' A request that changes something is sent once a probe.' : ''}
        </p>
      </fieldset>
    </div>
  )
}
