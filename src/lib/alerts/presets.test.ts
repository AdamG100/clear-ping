import { describe, expect, it } from 'vitest'
import { activePreset, PRESETS, stateOfPreset, type RuleState } from '@/lib/alerts/presets'

const blank: RuleState = { conditions: [{ metric: 'unreachable', threshold: 0 }], combine: 'any', combineCount: 2, byMinutes: false, minutes: 5, readings: 3, clearAfter: 0 }
const preset = (id: string) => PRESETS.find(each => each.id === id)!

describe('activePreset', () => {
  it('matches a preset on its default value', () => {
    expect(activePreset(stateOfPreset(preset('latency'), blank))?.id).toBe('latency')
  })
  it('still matches once the value or the readings are changed', () => {
    expect(activePreset(stateOfPreset(preset('latency'), blank, 20, 5))?.id).toBe('latency')
    expect(activePreset(stateOfPreset(preset('certExpiry'), blank, 2))?.id).toBe('certExpiry')
    expect(activePreset(stateOfPreset(preset('httpStatus'), blank, 404))?.id).toBe('httpStatus')
  })
  it('is told apart by metric and operator', () => {
    const below = stateOfPreset(preset('latency'), blank)
    below.conditions = [{ metric: 'latency', threshold: 20, operator: 'lt' }]
    expect(activePreset(below)).toBeNull()
    const exact = stateOfPreset(preset('httpStatus'), blank)
    exact.conditions = [{ metric: 'httpStatus', threshold: 500, operator: 'eq' }]
    expect(activePreset(exact)).toBeNull()
  })
  it('lets go once the rule is built into something else', () => {
    const latency = stateOfPreset(preset('latency'), blank)
    expect(activePreset({ ...latency, byMinutes: true })).toBeNull()
    expect(activePreset({ ...latency, clearAfter: 2 })).toBeNull()
    expect(activePreset({ ...latency, combine: 'all' })).toBeNull()
    expect(activePreset({ ...latency, conditions: [{ ...latency.conditions[0], window: 5 }] })).toBeNull()
    expect(activePreset({ ...latency, conditions: [{ ...latency.conditions[0], clearThreshold: 100 }] })).toBeNull()
    expect(activePreset({ ...latency, conditions: [...latency.conditions, { metric: 'jitter', threshold: 10 }] })).toBeNull()
  })
})

describe('stateOfPreset', () => {
  it('carries the value and readings, and resets the rest', () => {
    const state = stateOfPreset(preset('httpStatus'), { ...blank, byMinutes: true, clearAfter: 4 }, 400, 2)
    expect(state.conditions).toEqual([{ metric: 'httpStatus', threshold: 400, operator: 'gte' }])
    expect(state.readings).toBe(2)
    expect(state.byMinutes).toBe(false)
    expect(state.clearAfter).toBe(0)
  })
})
