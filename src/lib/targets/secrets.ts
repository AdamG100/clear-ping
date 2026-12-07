import type { HttpHeader, ProbeConfig } from '@/types/probe'

/**
 * Keeping a monitor's secrets out of everything that is shown, shared or
 * logged.
 *
 * A request header can hold a credential (`Authorization`, an API key). Its
 * value is kept in a table of its own, and the monitor's stored settings hold
 * the header's name alone. So the monitor as the API returns it, the share
 * link, the export file and what an assistant is told never had the value in
 * them to leave out: a place that forgets to hide it shows a name, not a
 * secret. Only a reading being taken puts the values back, in memory, on the
 * way to the probe.
 *
 * Pure, with no Node imports: the form uses it to say which headers already
 * have a value.
 */

/** What the settings of a monitor hold apart from what is secret in them. */
export interface SplitConfig {
  /** The settings with the secret values taken out: what is stored and shown. */
  config: ProbeConfig;
  /** Header values by name as given, to be kept. A name given without a value is not here: its stored value stays. */
  values: Map<string, string>;
  /** Every header name in the settings, which is what the rest of the stored values are held against. */
  names: string[];
}

export function splitSecrets(config: ProbeConfig | undefined): SplitConfig {
  const values = new Map<string, string>();
  if (!config?.headers?.length) return { config: config ?? {}, values, names: [] };

  const headers: HttpHeader[] = config.headers.map(header => {
    if (typeof header.value === 'string' && header.value !== '') values.set(header.name.toLowerCase(), header.value);
    return { name: header.name };
  });
  return { config: { ...config, headers }, values, names: headers.map(header => header.name.toLowerCase()) };
}

/** A monitor's settings with no secret in them, whatever they were given as. */
export function withoutSecrets(config: ProbeConfig | undefined): ProbeConfig {
  return splitSecrets(config).config;
}

/**
 * The settings of a monitor ready for a probe: each header with its stored
 * value. Null, with the name, when a header has none, which is a monitor
 * that was imported or made without the value, and is said in its readings
 * rather than sent as a header that is empty.
 */
export function withSecrets(config: ProbeConfig, stored: ReadonlyMap<string, string>): { ok: true; config: ProbeConfig } | { ok: false; missing: string } {
  if (!config.headers?.length) return { ok: true, config };
  const headers: HttpHeader[] = [];
  for (const header of config.headers) {
    const value = header.value || stored.get(header.name.toLowerCase());
    if (value === undefined || value === '') return { ok: false, missing: header.name };
    headers.push({ name: header.name, value });
  }
  return { ok: true, config: { ...config, headers } };
}
