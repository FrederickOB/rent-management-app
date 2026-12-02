// Applies ADR-009's rule to the results testers sent (M12 decision 5).
//
//   node tools/latency-test/decide.mjs results.txt [--af-south-services-confirmed]
//
// results.txt is the WhatsApp messages pasted as they are; only their `#LT1` lines are read.
// Pass --af-south-services-confirmed only after checking that every service we need runs in
// af-south-1 (README.md).
import { readFileSync } from 'node:fs';
import { decide, parseResults } from './stats.js';

const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error(
    'usage: node tools/latency-test/decide.mjs <results.txt> [--af-south-services-confirmed]',
  );
  process.exit(2);
}
const runs = parseResults(readFileSync(file, 'utf8'));
const byPlace = {};
for (const r of runs) {
  const key = `${r.city} ${r.network}`;
  byPlace[key] = (byPlace[key] ?? 0) + 1;
}
const result = decide(runs, { afSouthServicesConfirmed: flag === '--af-south-services-confirmed' });
console.log(JSON.stringify({ runs: runs.length, byPlace, ...result }, null, 2));
