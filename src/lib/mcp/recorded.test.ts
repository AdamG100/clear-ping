import { describe, expect, it } from 'vitest'
import { recordedCall, shownCall } from './recorded'

describe('what the activity record keeps of a call', () => {
  it('names the headers and the settings, without what is secret in them', () => {
    const line = recordedCall(
      {
        targets: [
          { address: 'https://jo:hunter2@api.example.com/health', settings: { method: 'GET', headers: [{ name: 'Authorization', value: 'Bearer s3cret' }] } },
          { address: '192.0.2.1', probe: 'blacklist', settings: { dqsKey: 'abcdef123456', checkHours: 6 } },
        ],
      },
      false
    )
    expect(line).not.toMatch(/hunter2|s3cret|abcdef123456/)
    expect(JSON.parse(line)).toEqual({
      targets: [
        { address: 'https://(not kept)@api.example.com/health', settings: { method: 'GET', headers: [{ name: 'Authorization', value: '(not kept)' }] } },
        { address: '192.0.2.1', probe: 'blacklist', settings: { dqsKey: '(not kept)', checkHours: 6 } },
      ],
    })
  })

  it('leaves them out however badly the call was formed', () => {
    for (const args of [
      { target: 'API', headers: { Authorization: 's3cret' } },
      { target: 'API', settings: { headers: ['X-Api-Key: s3cret'] } },
      { target: 'API', settings: { headers: 'X-Api-Key: s3cret' } },
      { target: 'API', settings: '{"headers":[{"name":"X-Api-Key","value":"s3cret"}]}' },
      { target: 'API', settings: '{"headers":[{"name":"X-Api-Key","value":"s3cret"' },
      { targets: '[{"settings":{"dqsKey":"s3cret"}}]' },
    ]) {
      const line = recordedCall(args, true)
      expect(line, JSON.stringify(args)).not.toContain('s3cret')
      expect(line).toMatch(/^Failed: \{/)
    }
  })

  it('keeps an ordinary call as it was', () => {
    expect(recordedCall({ target: 'Router', interval_seconds: 60 }, false)).toBe('{"target":"Router","interval_seconds":60}')
  })
})

describe('a line kept before secrets were left out', () => {
  it('is shown without them, even one that was cut short', () => {
    const whole = 'Failed: ' + JSON.stringify({ target: 'API', settings: { headers: [{ name: 'X', value: 's3cret' }] } })
    expect(shownCall(whole)).not.toContain('s3cret')
    expect(shownCall(whole)).toContain('"target":"API"')
    expect(shownCall(whole.slice(0, -4))).toBe('Failed: (not kept)')
    expect(shownCall('{"target":"Router","interval')).toBe('{"target":"Router","interval')
  })
})
