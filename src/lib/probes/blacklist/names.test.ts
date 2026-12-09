import { describe, expect, it } from 'vitest'
import { parseBlacklistTarget } from './address'
import { MAX_NAMED, lookupNames, type NameResolver } from './names'

const subject = (text: string) => {
  const parsed = parseBlacklistTarget(text)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.subject
}

const resolver: NameResolver = {
  reverse: async address => {
    if (address === '192.0.2.1') return ['Mail.Example.NET.']
    throw new Error('ENOTFOUND')
  },
  resolve4: async name => {
    if (name === 'example.net') return ['198.51.100.7']
    throw new Error('ENOTFOUND')
  },
}

describe('lookupNames', () => {
  it('gives the reverse DNS name of an address and the address of a domain, and leaves out what does not answer', async () => {
    expect(await lookupNames(subject('192.0.2.1, 192.0.2.2, example.net, example.org'), { resolver })).toEqual({
      '192.0.2.1': 'mail.example.net',
      'example.net': '198.51.100.7',
    })
  })

  it('names only the first few of a range', async () => {
    const asked: string[] = []
    await lookupNames(subject('192.0.2.0/24'), { resolver: { ...resolver, reverse: async address => { asked.push(address); return [] } } })
    expect(asked).toHaveLength(MAX_NAMED)
  })
})
