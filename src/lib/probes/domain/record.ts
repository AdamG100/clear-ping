/**
 * Reading what a registry answers to an RDAP domain query (RFC 9083).
 *
 * Only what a monitor needs: when it was registered, when it expires, who the
 * registrar is, and its status. Pure, and tried against what real registries
 * answered, as they differ in what they say: one gives the expiry, another the
 * registrar and no expiry, and some neither.
 */

export interface DomainRecord {
  /** The name the registry answered for, in its own spelling. */
  name: string;
  registeredAt?: number;
  expiresAt?: number;
  registrar?: string;
  status: string[];
}

interface RdapEvent { eventAction?: unknown; eventDate?: unknown }
interface RdapEntity { roles?: unknown; vcardArray?: unknown; publicIds?: unknown; handle?: unknown }

function timeOf(value: unknown): number | undefined {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : undefined;
}

/** The "fn" (formatted name) of an entity's vCard. */
function vcardName(entity: RdapEntity): string | undefined {
  const properties = Array.isArray(entity.vcardArray) ? entity.vcardArray[1] : undefined;
  if (!Array.isArray(properties)) return undefined;
  for (const property of properties) {
    if (Array.isArray(property) && property[0] === 'fn' && typeof property[3] === 'string' && property[3].trim()) {
      return property[3].trim().slice(0, 120);
    }
  }
  return undefined;
}

function registrarOf(entities: unknown): string | undefined {
  if (!Array.isArray(entities)) return undefined;
  for (const entity of entities as RdapEntity[]) {
    if (!Array.isArray(entity?.roles) || !entity.roles.includes('registrar')) continue;
    return vcardName(entity);
  }
  return undefined;
}

/**
 * The record in an answer, or null when the answer is not for a domain, or for
 * a different name than the one asked: a server that answers for the parent of a
 * subdomain has not said anything about it.
 */
export function readDomainRecord(raw: unknown, asked: string): DomainRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const answer = raw as { objectClassName?: unknown; ldhName?: unknown; unicodeName?: unknown; events?: unknown; status?: unknown; entities?: unknown };
  if (answer.objectClassName !== 'domain') return null;

  const names = [answer.ldhName, answer.unicodeName].filter((name): name is string => typeof name === 'string');
  const wanted = asked.toLowerCase().replace(/\.$/, '');
  if (names.length > 0 && !names.some(name => name.toLowerCase().replace(/\.$/, '') === wanted)) return null;

  const when = (action: string) => {
    const found = Array.isArray(answer.events)
      ? (answer.events as RdapEvent[]).find(event => typeof event?.eventAction === 'string' && event.eventAction.toLowerCase() === action)
      : undefined;
    return timeOf(found?.eventDate);
  };

  const registeredAt = when('registration');
  const expiresAt = when('expiration');
  const registrar = registrarOf(answer.entities);
  return {
    name: names[0] ?? asked,
    ...(registeredAt !== undefined ? { registeredAt } : {}),
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    ...(registrar ? { registrar } : {}),
    status: Array.isArray(answer.status) ? answer.status.filter((status): status is string => typeof status === 'string').slice(0, 10) : [],
  };
}
