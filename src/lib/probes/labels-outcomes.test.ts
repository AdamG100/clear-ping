import { describe, expect, it } from 'vitest'
import { probeVocabulary } from './labels'

describe('what the loss card says for a cron job, an SSL certificate and a domain', () => {
  it('counts expected calls, not packets', () => {
    const outcomes = probeVocabulary('heartbeat').outcomes!
    expect(outcomes.allGood(2)).toBe('All 2 expected calls came in')
    expect(outcomes.allGood(1)).toBe('The one expected call came in')
    expect(outcomes.someBad(1, 3)).toBe('1 of 3 expected calls did not come')
    expect(`${outcomes.good} ${outcomes.bad} ${outcomes.barNote} ${outcomes.barEmpty}`).not.toMatch(/packet|lost|came back in full/i)
  })

  it('counts checks for a certificate and a domain', () => {
    for (const type of ['ssl', 'domainExpiry'] as const) {
      const outcomes = probeVocabulary(type).outcomes!
      expect(outcomes.allGood(4)).toBe('All 4 checks passed')
      expect(outcomes.someBad(1, 4)).toBe('1 of 4 checks failed')
    }
  })

  it('leaves the kinds that send packets as they were', () => {
    expect(probeVocabulary('ping').outcomes).toBeUndefined()
  })
})
