import { describe, expect, it } from 'vitest'
import { MIN_PASSWORD_LENGTH, passwordProblem, usernameProblem, USERNAME_RULE } from './credentials'

describe('passwords', () => {
  it('asks for a password long enough to be worth having', () => {
    expect(passwordProblem('short')).toMatch(/at least 10/)
    expect(passwordProblem(undefined)).toMatch(/at least 10/)
    expect(passwordProblem('x'.repeat(MIN_PASSWORD_LENGTH - 1))).not.toBeNull()
    expect(passwordProblem('long enough!')).toBeNull()
  })
})

describe('usernames', () => {
  it('takes letters, digits, dots, dashes, underscores and @', () => {
    expect(usernameProblem('adam')).toBeNull()
    expect(usernameProblem('Adam.G_1-x@example')).toBeNull()
  })

  it('refuses spaces, other characters, nothing and too long, with the rule', () => {
    for (const name of ['QA-S user 1', 'a b', '', 'é', 'x'.repeat(65)]) {
      expect(usernameProblem(name)).toBe(USERNAME_RULE)
    }
  })
})
