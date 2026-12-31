import { describe, expect, it, vi } from 'vitest'
import { LookupBusyError, lookUpKept, MAX_LOOKUPS_PER_MINUTE } from './lookup'
import { resolveResource, type ResourceLookup } from './ripestat'

const answer = (prefix: string): ResourceLookup => ({ prefix, address: null, origins: [], announcedBy: [], within: [], inside: [] })

describe('looking up what to watch', () => {
  it('asks once for the same address, and again once the answer is old', async () => {
    const look = vi.fn(async (resource: string) => answer(resource))
    await lookUpKept('192.0.2.1', 1_000, look)
    await lookUpKept(' 192.0.2.1 ', 2_000, look)
    expect(look).toHaveBeenCalledTimes(1)
    await lookUpKept('192.0.2.1', 400_000, look)
    expect(look).toHaveBeenCalledTimes(2)
  })

  it('does not keep a failure', async () => {
    const look = vi.fn(async (resource: string) => answer(resource)).mockRejectedValueOnce(new Error('RIPEstat answered 500'))
    await expect(lookUpKept('192.0.2.2', 1_000_000, look)).rejects.toThrow('500')
    await expect(lookUpKept('192.0.2.2', 1_000_001, look)).resolves.toBeTruthy()
  })

  it('turns new ones away after so many in a minute, and not for good', async () => {
    const look = vi.fn(async (resource: string) => answer(resource))
    const at = 2_000_000
    for (let index = 0; index < MAX_LOOKUPS_PER_MINUTE; index++) await lookUpKept(`198.51.100.${index}`, at, look)
    await expect(lookUpKept('198.51.100.200', at, look)).rejects.toBeInstanceOf(LookupBusyError)
    await expect(lookUpKept('198.51.100.1', at, look)).resolves.toBeTruthy()
    await expect(lookUpKept('198.51.100.200', at + 61_000, look)).resolves.toBeTruthy()
  })

  it('never sends a private address out', async () => {
    const fetching = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('asked'))
    for (const resource of ['192.168.1.5', '10.0.0.0/16', 'fd00::1', '169.254.1.1']) {
      await expect(resolveResource(resource), resource).rejects.toThrow('not on the internet')
    }
    expect(fetching).not.toHaveBeenCalled()
    fetching.mockRestore()
  })
})
