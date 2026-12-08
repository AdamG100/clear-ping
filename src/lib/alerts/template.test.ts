import { describe, expect, it } from 'vitest'
import { renderTemplate, SAMPLE_VALUES } from './template'

describe('renderTemplate', () => {
  it('fills in every placeholder', () => {
    expect(renderTemplate('{monitor} ({group}) is {state}: {condition}, now {value}, {probes}, since {since}', SAMPLE_VALUES)).toBe(
      'Example monitor (Web servers) is firing: Latency above 200 ms, now 412 ms, 2 of 3 failing, since 14:05'
    )
  })

  it('fills a placeholder in as many times as it is written, and leaves other braces alone', () => {
    expect(renderTemplate('{monitor} {monitor} {nothing} {{state}}', SAMPLE_VALUES)).toBe('Example monitor Example monitor {nothing} {firing}')
  })

  it('does not read what a value says as another placeholder', () => {
    expect(renderTemplate('{monitor}', { ...SAMPLE_VALUES, monitor: '{state}' })).toBe('{state}')
  })
})
