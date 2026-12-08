import { describe, expect, it } from 'vitest'
import type { AlertAction } from '@/types/alert-rules'
import { actionsOf, customMessage, escalations, legacyFieldsOf, notifyUrlsOf, parseActions, repeaters, syncActions, urlsForTransition } from './actions'

const old = { notifyUrls: ['discord://1/a'], traceOnFire: true, traceCooldownMinutes: 15, traceKeepCount: 10, traceKeepDays: 30 }

describe('an alert with no actions stored', () => {
  it('is its URLs and, if it traces, a trace: what it always did', () => {
    expect(actionsOf(old)).toEqual([
      { type: 'notify', urls: ['discord://1/a'] },
      { type: 'trace', cooldownMinutes: 15, keepCount: 10, keepDays: 30 },
    ])
    expect(actionsOf({ ...old, notifyUrls: [], traceOnFire: false })).toEqual([])
  })

  it('sends to its URLs when it fires and when it clears, and never repeats or escalates', () => {
    expect(urlsForTransition(old, 'firing')).toEqual(['discord://1/a'])
    expect(urlsForTransition(old, 'resolved')).toEqual(['discord://1/a'])
    expect(repeaters(old)).toEqual([])
    expect(escalations(old)).toEqual([])
    expect(customMessage(old)).toBeNull()
  })
})

describe('an alert with actions', () => {
  const actions: AlertAction[] = [
    { type: 'notify', urls: ['discord://1/a'], onClear: false, repeatMinutes: 30 },
    { type: 'escalate', afterMinutes: 60, urls: ['mailto://oncall@example.net'] },
    { type: 'escalate', afterMinutes: 15, urls: ['slack://a/b/c'] },
    { type: 'message', title: 'Down: {monitor}' },
  ]
  const alert = { ...old, actions }

  it('does not tell a notify action that does not want to hear when it clears', () => {
    expect(urlsForTransition(alert, 'firing')).toEqual(['discord://1/a'])
    expect(urlsForTransition(alert, 'resolved')).toEqual([])
  })

  it('lists repeats and escalations, soonest first', () => {
    expect(repeaters(alert)).toEqual([{ urls: ['discord://1/a'], everyMinutes: 30 }])
    expect(escalations(alert).map(each => each.afterMinutes)).toEqual([15, 60])
  })

  it('has a message only when it says something', () => {
    expect(customMessage(alert)).toEqual({ title: 'Down: {monitor}', body: undefined })
    expect(customMessage({ ...old, actions: [{ type: 'message' }] })).toBeNull()
  })

  it('keeps the older fields in step', () => {
    expect(legacyFieldsOf(actions)).toEqual({ notifyUrls: ['discord://1/a'], traceOnFire: false })
    expect(legacyFieldsOf([{ type: 'notify', urls: ['a://b'] }, { type: 'trace', cooldownMinutes: 5, keepCount: 3, keepDays: 7 }])).toEqual({
      notifyUrls: ['a://b'], traceOnFire: true, traceCooldownMinutes: 5, traceKeepCount: 3, traceKeepDays: 7,
    })
    expect(notifyUrlsOf(actions)).toEqual(['discord://1/a'])
  })
})

describe('changing an alert through its older fields', () => {
  const actions: AlertAction[] = [
    { type: 'notify', urls: ['discord://1/a'], repeatMinutes: 30 },
    { type: 'escalate', afterMinutes: 60, urls: ['mailto://x@example.net'] },
    { type: 'trace', cooldownMinutes: 15, keepCount: 10, keepDays: 30 },
  ]

  it('swaps the URLs and keeps what the action says besides', () => {
    expect(syncActions(actions, { notifyUrls: ['slack://a/b/c'] })[0]).toEqual({ type: 'notify', urls: ['slack://a/b/c'], repeatMinutes: 30 })
  })

  it('adds a notify action to an alert that had none', () => {
    expect(syncActions([], { notifyUrls: ['slack://a/b/c'] })).toEqual([{ type: 'notify', urls: ['slack://a/b/c'] }])
  })

  it('turns tracing off and on', () => {
    expect(syncActions(actions, { traceOnFire: false }).some(action => action.type === 'trace')).toBe(false)
    expect(syncActions(actions.slice(0, 2), { traceOnFire: true }).at(-1)).toMatchObject({ type: 'trace', cooldownMinutes: 15 })
    expect(syncActions(actions, { traceKeepCount: 3 }).at(-1)).toEqual({ type: 'trace', cooldownMinutes: 15, keepCount: 3, keepDays: 30 })
    // Settings alone do not start tracing.
    expect(syncActions(actions.slice(0, 2), { traceKeepCount: 3 })).toEqual(actions.slice(0, 2))
  })
})

describe('checking actions', () => {
  it('accepts each kind and tidies it', () => {
    const parsed = parseActions([
      { type: 'notify', urls: 'discord://1/a\nmailto://x@example.net', onClear: true, repeatMinutes: 10 },
      { type: 'escalate', afterMinutes: 30, urls: ['slack://a/b/c'] },
      { type: 'trace' },
      { type: 'message', title: '  Down  ', body: '' },
    ])
    expect(parsed).toEqual({
      ok: true,
      actions: [
        { type: 'notify', urls: ['discord://1/a', 'mailto://x@example.net'], repeatMinutes: 10 },
        { type: 'escalate', afterMinutes: 30, urls: ['slack://a/b/c'] },
        { type: 'trace', cooldownMinutes: 15, keepCount: 10, keepDays: 30 },
        { type: 'message', title: 'Down' },
      ],
    })
  })

  it.each([
    ['not a list', 'nope', 'actions is a list'],
    ['an unknown type', [{ type: 'page' }], 'type'],
    ['a notify with a bad URL', [{ type: 'notify', urls: ['not a url'] }], 'Apprise URLs'],
    ['a repeat of nought minutes', [{ type: 'notify', urls: [], repeatMinutes: 0 }], 'repeatMinutes'],
    ['an escalation with nowhere to go', [{ type: 'escalate', afterMinutes: 5, urls: [] }], 'at least one'],
    ['an escalation with no wait', [{ type: 'escalate', afterMinutes: 0, urls: ['a://b'] }], 'afterMinutes'],
    ['a trace that keeps none', [{ type: 'trace', keepCount: 0 }], 'keepCount'],
    ['a message too long', [{ type: 'message', body: 'x'.repeat(2001) }], 'body'],
    ['two notify actions', [{ type: 'notify', urls: [] }, { type: 'notify', urls: [] }], 'at most one notify'],
    ['too many escalations', Array.from({ length: 5 }, () => ({ type: 'escalate', afterMinutes: 5, urls: ['a://b'] })), 'escalations'],
  ])('refuses %s', (_name, raw, message) => {
    const parsed = parseActions(raw)
    expect(parsed.ok).toBe(false)
    expect(parsed.ok ? '' : parsed.error).toContain(message)
  })
})
