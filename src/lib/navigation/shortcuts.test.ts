import { describe, expect, it } from 'vitest'
import { isTypingTarget, resolveKey, SHORTCUTS } from './shortcuts'

describe('shortcuts', () => {
  it('has no two that start the same way and end differently, or repeat', () => {
    const joined = SHORTCUTS.map(shortcut => shortcut.keys.join(' '))
    expect(new Set(joined).size).toBe(joined.length)
    // A key that is a whole shortcut cannot also begin another.
    for (const a of SHORTCUTS) for (const b of SHORTCUTS) {
      if (a !== b && a.keys.length < b.keys.length) expect(b.keys.slice(0, a.keys.length)).not.toEqual(a.keys)
    }
  })

  it('reads a single key', () => {
    expect(resolveKey([], '/')).toEqual({ action: 'search' })
    expect(resolveKey([], '?')).toEqual({ action: 'help' })
    expect(resolveKey([], '[')).toEqual({ action: 'previous-monitor' })
    expect(resolveKey([], ']')).toEqual({ action: 'next-monitor' })
    expect(resolveKey([], 'x')).toBeNull()
  })

  it('waits after g, then goes', () => {
    expect(resolveKey([], 'g')).toEqual({ pending: ['g'] })
    expect(resolveKey(['g'], 'o')).toEqual({ action: 'go-overview' })
    expect(resolveKey(['g'], 'm')).toEqual({ action: 'go-monitors' })
    expect(resolveKey(['g'], 'a')).toEqual({ action: 'go-alerts' })
    expect(resolveKey(['g'], 'r')).toEqual({ action: 'go-routing' })
    expect(resolveKey(['g'], 's')).toEqual({ action: 'go-settings' })
  })

  it('drops a sequence that goes nowhere, but hears the key on its own', () => {
    expect(resolveKey(['g'], 'x')).toBeNull()
    expect(resolveKey(['g'], '/')).toEqual({ action: 'search' })
    expect(resolveKey(['g'], 'g')).toEqual({ pending: ['g'] })
  })

  it('leaves text being typed alone', () => {
    expect(isTypingTarget({ tagName: 'INPUT' })).toBe(true)
    expect(isTypingTarget({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true)
    expect(isTypingTarget({ tagName: 'DIV', getAttribute: () => 'true' })).toBe(true)
    expect(isTypingTarget({ tagName: 'BUTTON' })).toBe(false)
    expect(isTypingTarget(null)).toBe(false)
  })
})
