import type { TargetDefinition } from '@/types/probe'
import { targetAddressLabel } from '../probes/config'
import { resolverLabel } from '../probes/dns/resolvers'
import { probeVocabulary } from '../probes/labels'

/**
 * What a monitor will do once it is added, in a line, for someone deciding
 * whether to add monitors that somebody else made. Its name says what they
 * called it; this says what is contacted, how, and what is sent there.
 */

const MAX_ADDRESS = 300
const MAX_BODY = 120

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}… (${text.length.toLocaleString('en')} characters)` : text)

export function whatItDoes(target: TargetDefinition): string {
  const config = target.probeConfig
  const address = cut(targetAddressLabel(target), MAX_ADDRESS)

  switch (target.probeType) {
    case 'http': {
      const sent = [
        config.headers?.length ? `headers ${config.headers.map(header => header.name).join(', ')}` : '',
        config.body ? `body ${cut(config.body, MAX_BODY)}` : '',
      ].filter(Boolean)
      return [`${config.method ?? 'GET'} ${address}`, ...sent].join(' · ')
    }
    case 'dns':
      return [
        `DNS ${config.recordType ? `${config.recordType} ` : ''}${config.queryName ? `${config.queryName} at ${address}` : address}`,
        config.resolvers?.length ? `asks ${config.resolvers.map(resolver => (resolver.server ? `${resolver.server} (${resolverLabel(resolver)})` : resolverLabel(resolver))).join(', ')}` : '',
      ].filter(Boolean).join(' · ')
    case 'blacklist':
      return [`Blocklists ${address}`, config.resolver ? `asks ${config.resolver}` : ''].filter(Boolean).join(' · ')
    case 'heartbeat':
      return address
    default:
      return `${probeVocabulary(target.probeType).method} ${address}`
  }
}

/** Whether it sends something of its maker's choosing, and does not only look: worth a second look before adding. */
export function sendsSomething(target: TargetDefinition): boolean {
  const { method = 'GET', headers, body } = target.probeConfig
  return target.probeType === 'http' && ((method !== 'GET' && method !== 'HEAD') || !!body || !!headers?.some(header => header.value !== undefined))
}
