/**
 * What an assistant sent to a tool that changes something, as the activity
 * record keeps it: what was asked for, without the secrets in it. A request
 * header's value and a Spamhaus DQS key are kept apart from a monitor's
 * settings so that nothing shows them (targets/secrets.ts), and the record is
 * one more place they must not turn up.
 *
 * An assistant can send anything, in any shape, so this goes by what a value
 * is called wherever it is, not by where a well-formed call would have it.
 * Pure.
 */

const HIDDEN = '(not kept)'
const FAILED = 'Failed: '

/** What a secret is called, whichever field it was put in. */
const SECRET_NAME = /key|token|secret|passw|authorization|cookie|credential/i

/** The user name and password an address can carry: `https://user:password@host`. */
const LOGIN_IN_URL = /:\/\/[^/?#\s"]*@/g

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Request headers with their names alone, given as a list or as an object. */
function headerNames(headers: unknown): unknown {
  if (Array.isArray(headers)) return headers.map(header => (isRecord(header) && typeof header.name === 'string' ? { name: header.name, value: HIDDEN } : HIDDEN))
  if (isRecord(headers)) return Object.fromEntries(Object.keys(headers).map(name => [name, HIDDEN]))
  return HIDDEN
}

function withoutSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutSecrets)
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, inner]) => {
        if (name.toLowerCase() === 'headers') return [name, headerNames(inner)]
        return [name, SECRET_NAME.test(name) && inner !== null ? HIDDEN : withoutSecrets(inner)]
      })
    )
  }
  if (typeof value !== 'string') return value
  // Settings written out as text, where an object was asked for.
  if (/^\s*[[{]/.test(value)) {
    try {
      return withoutSecrets(JSON.parse(value))
    } catch {
      return HIDDEN
    }
  }
  return value.replace(LOGIN_IN_URL, `://${HIDDEN}@`)
}

/** The line the activity record keeps of a call. */
export function recordedCall(args: Record<string, unknown>, failed: boolean): string {
  return (failed ? FAILED : '') + JSON.stringify(withoutSecrets(args))
}

/**
 * A line kept before secrets were left out of it, as it may be shown now. One
 * that was cut short cannot be read back, so where it could hold a secret none
 * of it is shown.
 */
export function shownCall(detail: string): string {
  const failed = detail.startsWith(FAILED)
  try {
    const args: unknown = JSON.parse(failed ? detail.slice(FAILED.length) : detail)
    return isRecord(args) ? recordedCall(args, failed) : detail
  } catch {
    return /headers/i.test(detail) || SECRET_NAME.test(detail) || detail.search(LOGIN_IN_URL) >= 0 ? `${failed ? FAILED : ''}${HIDDEN}` : detail
  }
}
