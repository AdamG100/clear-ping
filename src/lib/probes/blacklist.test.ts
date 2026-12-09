import { describe, expect, it } from 'vitest'
import { executeBlacklistProbe, isNotChecked } from './blacklist'
import type { BlacklistResolver } from './blacklist/lookup'
import { listedNames, resultsOf } from './blacklist/standing'
import { isNotRecorded } from './unrecorded'

const failure = (code: string) => Object.assign(new Error(code), { code })

function resolverOf(answers: Record<string, string[] | Error>): BlacklistResolver {
  return {
    resolve4: async name => {
      const answer = answers[name]
      if (answer instanceof Error) throw answer
      if (!answer) throw failure('ENOTFOUND')
      return answer
    },
    resolveTxt: async () => [['Listed for tests']],
  }
}

const at = () => Date.UTC(2026, 11, 9)

describe('executeBlacklistProbe', () => {
  it('is up while it is on no list, with how many were asked', async () => {
    const result = await executeBlacklistProbe('t', '192.0.2.1', {}, { resolver: resolverOf({}), now: at })
    expect(result).toMatchObject({ success: true, latency: null, packetLoss: 0 })
    expect(resultsOf(result.details?.blacklist).filter(each => !each.needsKey).every(each => each.state === 'clean')).toBe(true)
    expect(result.details?.blacklist?.checked).toBeGreaterThan(10)
    expect(isNotRecorded(result)).toBe(false)
  })

  it('is down, naming the lists, when it is on any', async () => {
    const result = await executeBlacklistProbe('t', '127.0.0.2', {}, {
      resolver: resolverOf({ '2.0.0.127.zen.spamhaus.org': ['127.0.0.2'], '2.0.0.127.bl.spamcop.net': ['127.0.0.2'], '2.0.0.127.b.barracudacentral.org': ['127.0.0.2'] }),
      now: at,
    })
    expect(result).toMatchObject({ success: false, packetLoss: 100, errorMessage: 'Listed on 3: Spamhaus ZEN, Barracuda, SpamCop' })
    expect(resultsOf(result.details?.blacklist).filter(each => each.state === 'listed').map(each => each.list)).toEqual(['zen', 'barracuda', 'spamcop'])
    expect(resultsOf(result.details?.blacklist)[0].hits?.[0].reason).toBe('Listed for tests')
    expect(isNotRecorded(result)).toBe(false)
  })

  it('is neither up nor down when every list refused, and is not kept', async () => {
    const refusing: BlacklistResolver = { resolve4: async () => ['127.255.255.254'], resolveTxt: async () => [] }
    const refused = await executeBlacklistProbe('t', '192.0.2.1', {}, { resolver: refusing, now: at })
    expect(refused.success).toBe(false)
    expect(refused.errorMessage).toMatch(/^None of the \d+ lists could be checked/)
    expect(isNotChecked(refused)).toBe(true)
    expect(isNotRecorded(refused)).toBe(true)
  })

  it('reads the lists that need a missing key as not answering, and stays up', async () => {
    const result = await executeBlacklistProbe('t', '192.0.2.1', {}, { resolver: resolverOf({}), now: at, snds: null })
    expect(result.success).toBe(true)
    expect(resultsOf(result.details?.blacklist).filter(each => each.needsKey).map(each => [each.list, each.state])).toEqual([
      ['snds-blocked', 'unanswered'],
      ['snds-red', 'unanswered'],
      ['snds-yellow', 'unanswered'],
    ])
    expect(result.details?.blacklist?.checked).toBe(resultsOf(result.details?.blacklist).length - 3)
  })

  it('is neither up nor down when only lists that need a missing key are chosen', async () => {
    const result = await executeBlacklistProbe('t', '192.0.2.1', { lists: ['snds-red', 'snds-yellow'] }, { resolver: resolverOf({}), now: at, snds: null })
    expect(result.success).toBe(false)
    expect(result.errorMessage).toBe('Only Microsoft SNDS lists are chosen and no SNDS key is set: add one in Settings')
    expect(isNotChecked(result)).toBe(true)
    expect(isNotRecorded(result)).toBe(true)
  })

  it('does not call a domain listed on the lists of addresses', async () => {
    const result = await executeBlacklistProbe('t', 'example.net', {}, { resolver: resolverOf({ 'example.net.zen.spamhaus.org': ['127.0.0.2'] }), now: at })
    expect(result.success).toBe(true)
  })

  it('asks Spamhaus at the DQS zone when it has a key', async () => {
    const result = await executeBlacklistProbe('t', '127.0.0.2', { headers: [{ name: 'dqs-key', value: 'key123' }], lists: ['zen'] }, {
      resolver: resolverOf({ '2.0.0.127.key123.zen.dq.spamhaus.net': ['127.0.0.2'] }),
      now: at,
    })
    expect(result.success).toBe(false)
    expect(listedNames(result.details?.blacklist)).toEqual(['Spamhaus ZEN'])
  })

  it('asks a mix of addresses and domains, each of the lists that take it, and keeps what they are called', async () => {
    const result = await executeBlacklistProbe('t', '127.0.0.2, 198.51.100.0/30, bad.example.net', { lists: ['zen', 'dbl'] }, {
      resolver: resolverOf({ '2.0.0.127.zen.spamhaus.org': ['127.0.0.2'], 'bad.example.net.dbl.spamhaus.org': ['127.0.1.2'] }),
      names: { '127.0.0.2': 'mail.example.net' },
      now: at,
    })
    expect(result).toMatchObject({ success: false, errorMessage: 'Listed on 2: Spamhaus ZEN, Spamhaus DBL' })
    expect(result.details?.blacklist).toMatchObject({ addresses: 6, names: { '127.0.0.2': 'mail.example.net' } })
  })

  it('fails with the reason for an address it cannot read', async () => {
    const result = await executeBlacklistProbe('t', '192.0.2.0/8', {}, { resolver: resolverOf({}), now: at })
    expect(result.success).toBe(false)
    expect(isNotRecorded(result)).toBe(false)
  })
})
