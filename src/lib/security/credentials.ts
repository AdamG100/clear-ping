/**
 * What a username and a password have to look like. Pure, so the forms check
 * them as the person types with the same rule the server enforces.
 */

export const MIN_PASSWORD_LENGTH = 10
export const MAX_PASSWORD_LENGTH = 1024

/** Why a password will not do, or null if it will. */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    return `A password needs at least ${MIN_PASSWORD_LENGTH} characters`
  }
  if (password.length > MAX_PASSWORD_LENGTH) return 'That password is too long'
  return null
}

export const USERNAME = /^[A-Za-z0-9._@-]{1,64}$/

export const USERNAME_RULE = 'A username is 1 to 64 letters, digits, dots, dashes, underscores or @'

/** Why a username will not do, or null if it will. */
export function usernameProblem(username: string): string | null {
  return USERNAME.test(username) ? null : USERNAME_RULE
}
