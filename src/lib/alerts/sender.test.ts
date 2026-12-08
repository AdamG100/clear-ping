import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/security/settings-store', () => ({ getJsonSetting: vi.fn(), setJsonSetting: vi.fn() }))

const { readSender, NAME_MAX } = await import('./sender')

describe('the name notifications are posted as', () => {
  it('accepts a name of up to Discord’s 80 characters', () => {
    expect(readSender({ name: 'a'.repeat(NAME_MAX) })).toEqual({ name: 'a'.repeat(NAME_MAX), avatarUrl: null })
  })

  it('refuses a longer one, saying the limit and the length', () => {
    const read = readSender({ name: 'a'.repeat(120) })
    expect(read).toEqual({ error: expect.stringContaining('up to 80 characters') })
    expect((read as { error: string }).error).toContain('120')
  })
})
