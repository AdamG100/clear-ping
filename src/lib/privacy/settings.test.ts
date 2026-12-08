import { describe, expect, it, vi } from 'vitest'

vi.mock('../security/settings-store', () => ({ getJsonSetting: vi.fn(), setJsonSetting: vi.fn() }))

const { describePrivacyChange } = await import('./settings')
const { DEFAULT_PRIVACY } = await import('./current')

describe('describing a change to the privacy settings', () => {
  it('names each setting that changed, and what it is now', () => {
    const after = { ...DEFAULT_PRIVACY, hideAddresses: 'viewers' as const, checkForUpdates: !DEFAULT_PRIVACY.checkForUpdates, keepActivityDays: 30 }
    expect(describePrivacyChange(DEFAULT_PRIVACY, after)).toBe(
      `hide addresses: for viewers, keep activity: 30 days, check for updates: ${after.checkForUpdates ? 'on' : 'off'}`
    )
  })

  it('is empty when nothing changed', () => {
    expect(describePrivacyChange(DEFAULT_PRIVACY, { ...DEFAULT_PRIVACY })).toBe('')
  })
})
