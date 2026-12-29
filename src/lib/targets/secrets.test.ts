import { describe, expect, it } from 'vitest'
import type { ProbeConfig } from '@/types/probe'
import { splitSecrets, withSecrets } from './secrets'

const config: ProbeConfig = {
  scheme: 'https',
  path: '/status',
  method: 'POST',
  headers: [{ name: 'Authorization', value: 'Bearer abc123' }, { name: 'X-Trace' }],
}

describe('splitSecrets', () => {
  it('takes the values out and keeps the names', () => {
    const split = splitSecrets(config)
    expect(split.config.headers).toEqual([{ name: 'Authorization' }, { name: 'X-Trace' }])
    expect(JSON.stringify(split.config)).not.toContain('abc123')
    expect([...split.values]).toEqual([['authorization', 'Bearer abc123']])
    expect(split.names).toEqual(['authorization', 'x-trace'])
  })

  it('does not touch what the input holds', () => {
    splitSecrets(config)
    expect(config.headers![0].value).toBe('Bearer abc123')
  })

  it('leaves settings without headers as they are', () => {
    expect(splitSecrets({ path: '/' }).config).toEqual({ path: '/' })
    expect(splitSecrets(undefined).config).toEqual({})
  })

  it('has no value for a header given without one', () => {
    const split = splitSecrets({ headers: [{ name: 'X-Key', value: '' }] })
    expect(split.values.size).toBe(0)
    expect(split.names).toEqual(['x-key'])
  })
})

describe('what splitSecrets leaves', () => {
  it('is what may be shown', () => {
    expect(JSON.stringify(splitSecrets(config).config)).not.toContain('Bearer')
  })
})

describe('withSecrets', () => {
  const shown = splitSecrets(config).config

  it('puts the stored values back, whatever the case of the name', () => {
    const put = withSecrets(shown, new Map([['authorization', 'Bearer abc123'], ['x-trace', '1']]))
    expect(put).toEqual({
      ok: true,
      config: { ...shown, headers: [{ name: 'Authorization', value: 'Bearer abc123' }, { name: 'X-Trace', value: '1' }] },
    })
  })

  it('names the header that has no value', () => {
    expect(withSecrets(shown, new Map([['authorization', 'Bearer abc123']]))).toEqual({ ok: false, missing: 'X-Trace' })
  })

  it('has nothing to do without headers', () => {
    expect(withSecrets({ path: '/' }, new Map())).toEqual({ ok: true, config: { path: '/' } })
  })
})
