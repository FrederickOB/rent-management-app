import { describe, expect, it } from 'vitest';
import {
  decide,
  median,
  parseResults,
  percentile,
  plan,
  REGIONS,
  resultText,
  shuffle,
  summarise,
} from './stats.js';

/** A repeatable random source for the tests. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

describe('ADR-009 latency test statistics', () => {
  it('median and p90 are nearest-rank values: always a measured time, never rounded', () => {
    const times = [120, 90, 300, 110, 100, 105, 95, 130, 115, 2000];
    expect(median(times)).toBe(110);
    expect(percentile(times, 0.9)).toBe(300);
    expect(percentile([42], 0.9)).toBe(42);
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
  });

  it('visits every region once per round, in a fresh random order each round', () => {
    const steps = plan(20, REGIONS, seeded(7));
    expect(steps).toHaveLength(60);
    const orders = new Set();
    for (let round = 1; round <= 20; round += 1) {
      const regions = steps.filter((s) => s.round === round).map((s) => s.region);
      expect([...regions].sort()).toEqual([...REGIONS].sort());
      orders.add(regions.join());
    }
    expect(orders.size).toBeGreaterThan(1);
    expect(shuffle(REGIONS, seeded(1))).toHaveLength(3);
  });

  it('keeps cold and warm samples apart, and counts failures', () => {
    const samples = [
      { region: 'eu-west-1', kind: 'warm', ms: 100 },
      { region: 'eu-west-1', kind: 'warm', ms: 120 },
      { region: 'eu-west-1', kind: 'cold', ms: 400 },
      { region: 'eu-west-1', kind: 'cold', ms: null },
      { region: 'af-south-1', kind: 'warm', ms: 180 },
    ];
    const summary = summarise(samples);
    expect(summary['eu-west-1']).toEqual({
      failures: 1,
      warm: { n: 2, median: 100, p90: 120 },
      cold: { n: 1, median: 400, p90: 400 },
    });
    expect(summary['eu-west-2'].warm).toEqual({ n: 0, median: null, p90: null });
  });

  it('writes a WhatsApp text whose #LT1 line reads back, leaving the tester name out of it', () => {
    const summary = summarise([
      { region: 'af-south-1', kind: 'warm', ms: 190 },
      { region: 'af-south-1', kind: 'cold', ms: 700 },
      { region: 'eu-west-1', kind: 'warm', ms: 130 },
      { region: 'eu-west-1', kind: 'cold', ms: 500 },
      { region: 'eu-west-2', kind: 'warm', ms: 140 },
      { region: 'eu-west-2', kind: 'cold', ms: null },
    ]);
    const meta = { city: 'Accra', network: 'MTN', tester: 'Ama', when: '2026-11-20T18:05Z' };
    const text = resultText(meta, summary);
    expect(text.split('\n')[0]).toBe('Rent latency test | Accra | MTN | Ama | 2026-11-20T18:05Z');
    expect(text).toContain(
      'warm ms (median/p90): af-south-1 190/190, eu-west-1 130/130, eu-west-2 140/140',
    );
    expect(text).toContain('failed requests: 1');
    const machine = text.split('\n').find((l) => l.startsWith('#LT1'));
    expect(machine).not.toContain('Ama');
    expect(parseResults(`forwarded:\n${text}\nthanks`)).toEqual([
      {
        city: 'Accra',
        network: 'MTN',
        when: '2026-11-20T18:05Z',
        regions: {
          'af-south-1': {
            warmMedian: 190,
            warmP90: 190,
            coldMedian: 700,
            coldP90: 700,
            failures: 0,
          },
          'eu-west-1': {
            warmMedian: 130,
            warmP90: 130,
            coldMedian: 500,
            coldP90: 500,
            failures: 0,
          },
          'eu-west-2': {
            warmMedian: 140,
            warmP90: 140,
            coldMedian: null,
            coldP90: null,
            failures: 1,
          },
        },
      },
    ]);
  });
});

describe("ADR-009's decision rule", () => {
  const run = (network, af, euWest1, euWest2) => ({
    city: 'Accra',
    network,
    when: '2026-11-20T18:05Z',
    regions: {
      'af-south-1': { warmMedian: af },
      'eu-west-1': { warmMedian: euWest1 },
      'eu-west-2': { warmMedian: euWest2 },
    },
  });

  it('chooses af-south-1 when its mobile median is at least 30 ms lower and its services are confirmed', () => {
    const runs = [
      run('MTN', 100, 140, 150),
      run('Telecel', 110, 145, 140),
      run('AT', 105, 135, 150),
    ];
    expect(decide(runs, { afSouthServicesConfirmed: true })).toMatchObject({
      choice: 'af-south-1',
      medians: { 'af-south-1': 105, 'eu-west-1': 140, 'eu-west-2': 150 },
    });
  });

  it('otherwise chooses the faster EU region', () => {
    const close = [run('MTN', 120, 140, 145), run('Telecel', 125, 150, 140)];
    expect(decide(close, { afSouthServicesConfirmed: true }).choice).toBe('eu-west-1');
    const unconfirmed = [run('MTN', 50, 140, 130)];
    expect(decide(unconfirmed, { afSouthServicesConfirmed: false })).toMatchObject({
      choice: 'eu-west-2',
      reason: expect.stringContaining('not confirmed'),
    });
  });

  it('only mobile runs count; with none it falls back to eu-west-1', () => {
    const broadbandOnly = [run('Broadband', 10, 200, 200)];
    expect(decide(broadbandOnly, { afSouthServicesConfirmed: true })).toMatchObject({
      choice: 'eu-west-1',
      mobileRuns: 0,
    });
  });
});
