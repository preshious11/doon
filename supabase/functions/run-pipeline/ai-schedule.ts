// When to try again for a text that did not pass, and how much to ask the AI in one run. Pure code, so it can be tested on its own.
// A signal is never held back for its text. A text that does not pass is retried at 5, 15, 30 and 60 minutes after the signal was
// published, then every hour, until 24 hours have passed or the signal has closed.

export const RETRY_AFTER_MINUTES = [5, 15, 30, 60];
export const HOURLY_MINUTES = 60;
export const WINDOW_HOURS = 24;

// The AI has a free daily quota. New signals always come first; retries only use what is left of a small cap per run.
// Order of priority: explanations for new signals, then close texts for signals closed in the last 48 hours, then the backlog (retries
// for older signals) with a small share of each run.
export const NEW_PER_RUN = 3;
export const RETRIES_PER_RUN = 1;
export const TOTAL_PER_RUN = 4;
export const CLOSE_PER_RUN = 2;
export const CLOSE_TEXT_HOURS = 48;

/** A reply from the provider that says nothing about the text (limit reached, outage, timeout). It is not a failed attempt. */
export const PROVIDER_PREFIX = 'provider: ';
export const isProviderProblem = (reason: string): boolean => reason.startsWith(PROVIDER_PREFIX);

/** How long to wait after a provider problem: 10 minutes, doubling for each one in a row, at most 2 hours. */
export function providerBackoffMinutes(problemsInARow: number): number {
  return Math.min(10 * 2 ** Math.max(0, problemsInARow), 120);
}

/** How many provider problems the most recent entries show in a row. */
export function trailingProviderProblems(reasons: string[]): number {
  let n = 0;
  for (let i = reasons.length - 1; i >= 0 && isProviderProblem(reasons[i]); i -= 1) n += 1;
  return n;
}

/** When the next try is due, given how many tries have been made so far (1 after the first). Never earlier than `now`. */
export function nextRetryAt(anchor: Date, attemptsMade: number, now: Date): Date {
  const tries = Math.max(1, attemptsMade);
  const minutes = tries <= RETRY_AFTER_MINUTES.length ? RETRY_AFTER_MINUTES[tries - 1] : RETRY_AFTER_MINUTES[RETRY_AFTER_MINUTES.length - 1] + (tries - RETRY_AFTER_MINUTES.length) * HOURLY_MINUTES;
  const due = new Date(anchor.getTime() + minutes * 60_000);
  return due.getTime() < now.getTime() ? now : due;
}

export function windowEnd(anchor: Date): Date {
  return new Date(anchor.getTime() + WINDOW_HOURS * 3_600_000);
}

/** After 24 hours without a passing text, stop trying. */
export function shouldGiveUp(anchor: Date, now: Date): boolean {
  return now.getTime() >= windowEnd(anchor).getTime();
}

/** How many of each kind of attempt this run may make. New signals are served first and are never starved by retries. */
export function budgetFor(newWaiting: number, retriesDue: number): { fresh: number; retry: number } {
  const fresh = Math.min(newWaiting, NEW_PER_RUN);
  // Backlog keeps a small share while new signals wait; when none wait, it may use the free slots.
  const retry = Math.min(retriesDue, fresh > 0 ? RETRIES_PER_RUN : TOTAL_PER_RUN - 1, TOTAL_PER_RUN - fresh);
  return { fresh, retry: Math.max(0, retry) };
}

/** The most recent open signals first. */
export function newestFirst<T extends { published_at?: string | null; created_at?: string | null }>(rows: T[]): T[] {
  const at = (r: T) => Date.parse(r.published_at ?? r.created_at ?? '') || 0;
  return [...rows].sort((a, b) => at(b) - at(a));
}
