import { describe, expect, it } from 'vitest';
import { describeAlertSentence, serviceName, serviceNames } from './sentence';

const base = { metric: 'unreachable', threshold: 0, consecutiveProbes: 3 } as const;

describe('serviceName', () => {
  it('names a service by its scheme', () => {
    expect(serviceName('discord://1/abc')).toBe('Discord');
    expect(serviceName('mailto://user:pass@example.net')).toBe('email');
    expect(serviceName('json://hooks.example.net/x')).toBe('webhook');
  });
  it('names Discord by its web address too, and an unknown service by its own word', () => {
    expect(serviceName('https://discord.com/api/webhooks/1/abc')).toBe('Discord');
    expect(serviceName('foo://bar')).toBe('foo');
  });
  it('lists each service once', () => {
    expect(serviceNames(['discord://1/a', 'discord://2/b', 'slack://a/b/c'])).toEqual(['Discord', 'Slack']);
  });
});

describe('describeAlertSentence', () => {
  it('reads the rule back', () => {
    expect(
      describeAlertSentence(
        { ...base, policy: { kind: 'atLeast', count: 2 } },
        { monitors: 12, alsoCovers: 0, probeCount: 3, notifyUrls: ['discord://1/a'] }
      )
    ).toBe('Fires when any of 12 monitors stops responding for 3 readings in a row, from at least 2 probes. Sends to Discord.');
  });
  it('says when nothing is sent and nothing is ticked', () => {
    expect(describeAlertSentence({ metric: 'latency', threshold: 200, consecutiveProbes: 1 }, { monitors: 0, alsoCovers: 0, probeCount: 1, notifyUrls: [] })).toBe(
      'Fires when any monitor you tick has latency above 200 ms on a single reading. Shown here only, nothing is sent.'
    );
  });
  it('joins several services and counts what groups add', () => {
    const text = describeAlertSentence(
      { metric: 'packetLoss', threshold: 5, consecutiveProbes: 3, forMinutes: 5 },
      { monitors: 1, alsoCovers: 2, probeCount: 1, notifyUrls: ['discord://1/a', 'mailto://x@example.net', 'slack://a/b/c'] }
    );
    expect(text).toContain('has packet loss above 5% for 5 minutes');
    expect(text).toContain('Sends to Discord, email and Slack.');
  });
});
