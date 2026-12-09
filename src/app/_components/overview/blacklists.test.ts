import { describe, expect, it } from 'vitest'
import type { OverviewBlacklists } from '@/types/overview'
import { blacklistHeadline, listNamesLine } from './blacklists'

const summary = (changes: Partial<OverviewBlacklists>): OverviewBlacklists => ({ checks: 3, unchecked: 0, notAnswering: 0, listed: [], snds: null, ...changes })

describe('blacklistHeadline', () => {
  it('says how many are listed, in the danger tone', () => {
    const listed = [{ targetId: 'a', name: 'A', lists: 2, listNames: ['x', 'y'] }]
    expect(blacklistHeadline(summary({ listed, notAnswering: 2 }))).toEqual({ text: '3 checks · 1 listed', tone: 'danger', quiet: ['2 not answering'] })
  })
  it('is all clean only when something was read', () => {
    expect(blacklistHeadline(summary({})).text).toBe('All clean')
    expect(blacklistHeadline(summary({ unchecked: 1 })).quiet).toEqual(['1 not checked yet'])
    expect(blacklistHeadline(summary({ unchecked: 3 }))).toMatchObject({ text: 'Not checked yet', tone: 'neutral' })
  })
})

describe('listNamesLine', () => {
  it('shows the first two and counts the rest', () => {
    expect(listNamesLine(['Spamhaus ZEN', 'SpamCop', 'Barracuda'])).toBe('Spamhaus ZEN, SpamCop +1')
    expect(listNamesLine(['Spamhaus ZEN'])).toBe('Spamhaus ZEN')
  })
})
