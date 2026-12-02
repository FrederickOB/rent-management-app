// Statistics for the region latency test (ADR-009; M12 decision 5). Plain JavaScript with no
// imports, so index.html carries an exact copy inline (a test keeps the two the same).
// stats:begin

/** The regions ADR-009 compares. */
export const REGIONS = ['af-south-1', 'eu-west-1', 'eu-west-2'];
export const EU_REGIONS = ['eu-west-1', 'eu-west-2'];
export const MOBILE_NETWORKS = ['MTN', 'Telecel', 'AT'];
/** ADR-009: af-south-1 must beat the best EU region's mobile median by at least this much. */
export const AF_SOUTH_MARGIN_MS = 30;

/**
 * The nearest-rank percentile (q between 0 and 1) of a list of whole milliseconds: always one
 * of the measured values, so nothing is rounded. Null for an empty list.
 */
export function percentile(values, q) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil(q * sorted.length));
  return sorted[rank - 1];
}

export const median = (values) => percentile(values, 0.5);

/** Fisher-Yates, with the random source passed in so tests can fix it. */
export function shuffle(items, random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** The order of a run: every region once per round, in a fresh random order each round. */
export function plan(rounds, regions, random) {
  const steps = [];
  for (let round = 1; round <= rounds; round += 1) {
    for (const region of shuffle(regions, random)) steps.push({ round, region });
  }
  return steps;
}

/**
 * Median and p90 per region, cold and warm apart. A sample is { region, kind: 'cold' | 'warm',
 * ms: whole milliseconds, or null when the request failed }.
 */
export function summarise(samples, regions = REGIONS) {
  const result = {};
  for (const region of regions) {
    const entry = { failures: 0 };
    for (const kind of ['cold', 'warm']) {
      const times = [];
      for (const s of samples) {
        if (s.region !== region || s.kind !== kind) continue;
        if (s.ms === null) entry.failures += 1;
        else times.push(s.ms);
      }
      entry[kind] = { n: times.length, median: median(times), p90: percentile(times, 0.9) };
    }
    result[region] = entry;
  }
  return result;
}

const show = (value) => (value === null ? '-' : String(value));

/**
 * The text a tester sends on WhatsApp: a line for people, and a `#LT1` line the coordinator's
 * decide.mjs reads. The tester's name, if given, is only on the first line.
 */
export function resultText(meta, summary, regions = REGIONS) {
  const header = ['Rent latency test', meta.city, meta.network, meta.tester, meta.when]
    .filter(Boolean)
    .join(' | ');
  const line = (kind) =>
    `${kind} ms (median/p90): ` +
    regions
      .map((r) => `${r} ${show(summary[r][kind].median)}/${show(summary[r][kind].p90)}`)
      .join(', ');
  const failures = regions.reduce((sum, r) => sum + summary[r].failures, 0);
  const machine =
    `#LT1;${meta.city};${meta.network};${meta.when};` +
    regions
      .map((r) => {
        const s = summary[r];
        return `${r}=${show(s.warm.median)},${show(s.warm.p90)},${show(s.cold.median)},${show(s.cold.p90)},${s.failures}`;
      })
      .join(';');
  return [header, line('warm'), line('cold'), `failed requests: ${failures}`, machine].join('\n');
}

/** Reads every `#LT1` line in pasted text (WhatsApp messages, in any order). */
export function parseResults(text) {
  const runs = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('#LT1;')) continue;
    const [, city, network, when, ...regionParts] = line.split(';');
    const regions = {};
    for (const part of regionParts) {
      const [region, values] = part.split('=');
      if (!region || !values) continue;
      const [warmMedian, warmP90, coldMedian, coldP90, failures] = values
        .split(',')
        .map((v) => (v === '-' ? null : Number(v)));
      regions[region] = { warmMedian, warmP90, coldMedian, coldP90, failures };
    }
    runs.push({ city, network, when, regions });
  }
  return runs;
}

/**
 * ADR-009's rule over every run: the median, across mobile runs, of each run's warm median per
 * region. af-south-1 wins only if it is at least 30 ms below the best EU region and every
 * service we need runs there (confirmed by a person); otherwise the faster EU region.
 */
export function decide(runs, { afSouthServicesConfirmed }) {
  const mobile = runs.filter((r) => MOBILE_NETWORKS.includes(r.network));
  const medians = {};
  for (const region of REGIONS) {
    medians[region] = median(
      mobile.map((r) => r.regions[region]?.warmMedian).filter((v) => typeof v === 'number'),
    );
  }
  const eu = EU_REGIONS.filter((r) => medians[r] !== null).sort((a, b) => medians[a] - medians[b]);
  if (mobile.length === 0 || eu.length === 0) {
    return {
      choice: 'eu-west-1',
      reason: 'no mobile results: ADR-009 defaults to eu-west-1',
      medians,
      mobileRuns: mobile.length,
    };
  }
  const bestEu = eu[0];
  const af = medians['af-south-1'];
  const margin = af === null ? null : medians[bestEu] - af;
  if (margin !== null && margin >= AF_SOUTH_MARGIN_MS && afSouthServicesConfirmed) {
    return {
      choice: 'af-south-1',
      reason: `af-south-1 is ${margin} ms faster than ${bestEu} on mobile`,
      medians,
      mobileRuns: mobile.length,
    };
  }
  const why =
    margin !== null && margin >= AF_SOUTH_MARGIN_MS
      ? `af-south-1 is ${margin} ms faster, but its services are not confirmed`
      : `af-south-1 is not ${AF_SOUTH_MARGIN_MS} ms faster than ${bestEu} on mobile (${margin === null ? 'no data' : `${margin} ms`})`;
  return { choice: bestEu, reason: why, medians, mobileRuns: mobile.length };
}
// stats:end
