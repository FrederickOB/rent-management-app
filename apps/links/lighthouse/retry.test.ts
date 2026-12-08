import { describe, expect, it } from 'vitest';
import {
  LOST_TRACE_CODES,
  MAX_RUNS,
  lostTraceCode,
  runWithOneRetry,
  type RuntimeError,
} from './retry';

interface Report {
  readonly id: number;
  readonly runtimeError?: RuntimeError;
}

/** Lighthouse, answering with these reports in turn; `calls` counts the runs. */
function lighthouseAnswering(reports: readonly Report[]) {
  const state = { calls: 0, told: [] as string[] };
  const run = () => {
    const report = reports[state.calls];
    state.calls += 1;
    if (!report) throw new Error('Lighthouse was run more often than the test allows');
    return Promise.resolve(report);
  };
  const measure = () =>
    runWithOneRetry(
      run,
      (report) => report.runtimeError,
      (code) => state.told.push(code),
    );
  return { state, measure };
}

const LOST: RuntimeError = {
  code: 'NO_NAVSTART',
  message:
    'Something went wrong with recording the trace over your page load. Please run Lighthouse again. (NO_NAVSTART)',
};

describe('NFR-PERF a page whose trace Lighthouse lost is measured once more, and only once', () => {
  it('a report with no error stands, and Lighthouse runs once', async () => {
    const { state, measure } = lighthouseAnswering([{ id: 1 }]);
    const { run, retriedAfter } = await measure();
    expect(run.id).toBe(1);
    expect(retriedAfter).toBeUndefined();
    expect(state.calls).toBe(1);
    expect(state.told).toEqual([]);
  });

  it('a lost trace is measured again; the second report stands and the code is kept', async () => {
    const { state, measure } = lighthouseAnswering([{ id: 1, runtimeError: LOST }, { id: 2 }]);
    const { run, retriedAfter } = await measure();
    expect(run.id).toBe(2);
    expect(retriedAfter).toBe('NO_NAVSTART');
    expect(state.calls).toBe(2);
    expect(state.told).toEqual(['NO_NAVSTART']);
  });

  it('a second lost trace is not tried a third time: its error is returned, to fail the run', async () => {
    const { state, measure } = lighthouseAnswering([
      { id: 1, runtimeError: LOST },
      { id: 2, runtimeError: { ...LOST, code: 'NO_TRACING_STARTED' } },
      { id: 3 },
    ]);
    const { run } = await measure();
    expect(run.id).toBe(2);
    expect(run.runtimeError?.code).toBe('NO_TRACING_STARTED');
    expect(state.calls).toBe(2);
    expect(state.calls).toBeLessThanOrEqual(MAX_RUNS);
  });

  it.each(LOST_TRACE_CODES)('%s is a lost trace', (code) => {
    expect(lostTraceCode({ code, message: 'whatever it says' })).toBe(code);
  });

  it.each([
    ['a page that painted nothing', 'NO_FCP'],
    ['a page with no largest paint', 'NO_LCP'],
    ['a page that did not load', 'ERRORED_DOCUMENT_REQUEST'],
    ['a page that hung', 'PAGE_HUNG'],
    ['a load that timed out', 'PROTOCOL_TIMEOUT'],
  ])('%s (%s) is not retried', async (_what, code) => {
    expect(lostTraceCode({ code })).toBeUndefined();
    const { state, measure } = lighthouseAnswering([{ id: 1, runtimeError: { code } }, { id: 2 }]);
    const { run, retriedAfter } = await measure();
    expect(run.id).toBe(1);
    expect(retriedAfter).toBeUndefined();
    expect(state.calls).toBe(1);
  });

  it('the message alone never makes a retry: the code decides', () => {
    expect(lostTraceCode({ message: LOST.message })).toBeUndefined();
    expect(lostTraceCode(undefined)).toBeUndefined();
  });
});
