import { describe, expect, it } from 'vitest'
import type { BlacklistReading } from '@/types/probe'
import { blacklistStanding } from './standing'

const reading = (changes: Partial<BlacklistReading>): BlacklistReading => ({ checked: 30, listed: [], unchecked: [], addresses: 1, ...changes })
const listing = (list: string) => ({ list, name: list, codes: ['127.0.0.2'] })

describe('blacklistStanding', () => {
  it('is not checked yet before a reading', () => {
    expect(blacklistStanding(undefined)).toEqual({ state: 'unchecked', label: 'Not checked yet' })
  })

  it('is clean when nothing lists it', () => {
    expect(blacklistStanding(reading({}))).toEqual({ state: 'clean', label: 'Clean' })
  })

  it('counts each list once however many addresses are on it', () => {
    const standing = blacklistStanding(reading({ addresses: 2, listed: [listing('a'), { ...listing('a'), address: '192.0.2.2' }, listing('b')] }))
    expect(standing).toEqual({ state: 'listed', label: 'Listed on 2', lists: 2 })
  })

  it('is not clean when no list could be asked', () => {
    expect(blacklistStanding(reading({ checked: 0, lookup: 'error' })).state).toBe('error')
    expect(blacklistStanding(reading({ checked: 0 })).label).toBe("Couldn't check")
  })
})
