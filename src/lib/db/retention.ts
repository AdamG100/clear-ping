/**
 * How long readings are kept, from the environment.
 *
 * Every reading in full for CLEARPING_RETENTION_DAYS (90 unless set), and
 * after that, if CLEARPING_SUMMARY_DAYS asks for it, one summary for each hour
 * of them. Imports nothing, so the page's layout can read it.
 */
export interface Retention {
  /** Days each reading is kept in full, or null for good. */
  readings: number | null;
  /** Days from now that hourly summaries reach back, null for good, or undefined for none. */
  summaries: number | null | undefined;
}

type Env = Record<string, string | undefined>;

export function retention(env: Env = process.env): Retention {
  // What is not a number deletes nothing: a slip in a setting must not cost anyone their history.
  const days = (given: string) => {
    const number = Number(given);
    return Number.isFinite(number) && number > 0 ? number : null;
  };
  const readings = days(env.CLEARPING_RETENTION_DAYS ?? '90');
  const asked = env.CLEARPING_SUMMARY_DAYS?.trim();
  if (!asked || readings === null) return { readings, summaries: undefined };

  const summaries = days(asked);
  // Shorter than the readings themselves are kept, there is never anything to summarise.
  return { readings, summaries: summaries !== null && summaries <= readings ? undefined : summaries };
}

/** How many days back there can be anything to show, or null where nothing is ever deleted. */
export function historyDays({ readings, summaries } = retention()): number | null {
  return summaries === undefined ? readings : summaries;
}
