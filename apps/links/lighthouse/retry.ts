/**
 * One more try when Lighthouse could not record the page's trace.
 *
 * Lighthouse sometimes loses the trace of a page load ("Something went wrong with recording the
 * trace over your page load. Please run Lighthouse again."). Nothing was measured, so nothing
 * can be judged: the page is measured once more, and only once. Every other outcome stands as it
 * is: a page that painted nothing (NO_FCP), any other Lighthouse error, a second lost trace, and
 * a report that misses a budget (`lhci assert` judges those, and never sees a retry).
 */

/** How a Lighthouse report says that it failed. */
export interface RuntimeError {
  readonly code?: string;
  readonly message?: string;
}

/**
 * Lighthouse's codes for a trace it could not read, the ones it reports with that message
 * (lighthouse 12.6: core/lib/lh-error.js, "Trace parsing errors").
 */
export const LOST_TRACE_CODES: readonly string[] = [
  'NO_TRACING_STARTED',
  'NO_RESOURCE_REQUEST',
  'NO_NAVSTART',
  'NO_DCL',
];

/** At most this many Lighthouse runs for one page. */
export const MAX_RUNS = 2;

/** The code of a lost trace, when that is why the report failed; nothing for any other failure. */
export function lostTraceCode(error: RuntimeError | undefined): string | undefined {
  const code = error?.code;
  return code !== undefined && LOST_TRACE_CODES.includes(code) ? code : undefined;
}

export interface Runs<R> {
  /** The run that stands: the first, unless its trace was lost. */
  readonly run: R;
  /** The code of the lost trace, when the page was measured a second time. */
  readonly retriedAfter?: string;
}

/**
 * Runs Lighthouse, and once more if the first run lost its trace. `again` is told the code just
 * before the second run. The second run is returned whatever it says.
 */
export async function runWithOneRetry<R>(
  run: () => Promise<R>,
  errorOf: (result: R) => RuntimeError | undefined,
  again: (code: string) => void,
): Promise<Runs<R>> {
  const first = await run();
  const code = lostTraceCode(errorOf(first));
  if (code === undefined) return { run: first };
  again(code);
  return { run: await run(), retriedAfter: code };
}
