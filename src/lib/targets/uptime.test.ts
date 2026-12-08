import { describe, expect, it } from 'vitest'
import { uptimeText, uptimeTone } from './uptime'

describe('uptimeText', () => {
  it('has no figure for a monitor that was not measured', () => {
    expect(uptimeText(null)).toBe('—')
    expect(uptimeText(undefined)).toBe('—')
  })

  it('rounds down, so an outage never reads as a perfect day', () => {
    expect(uptimeText(99.996)).toBe('99.99%')
    expect(uptimeText(100)).toBe('100%')
    expect(uptimeText(97.5)).toBe('97.5%')
  })
})

describe('uptimeTone', () => {
  it('colours by how much of the day was answered', () => {
    expect(uptimeTone(100)).toBe('text-success')
    expect(uptimeTone(99.5)).toBe('text-success')
    expect(uptimeTone(98)).toBe('text-warning')
    expect(uptimeTone(94.9)).toBe('text-destructive')
    expect(uptimeTone(null)).toBe('text-muted-foreground')
  })
})
