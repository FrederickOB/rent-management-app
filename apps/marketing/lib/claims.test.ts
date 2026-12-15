import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M17 plan section 4: what the marketing site must never claim. This reads every word the site
 * shows (content/ and the pages and components that hold copy) and fails on the phrases and
 * patterns the plan rules out. It cannot judge every sentence; the founder's read-through does
 * that (M17 plan 8, part c). It stops the easy slips.
 */

const root = path.resolve(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return name === 'three' ? [] : files(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.scene.tsx')
      ? [full]
      : [];
  });
}

const sources = ['content', 'app', 'components'].flatMap((d) => files(path.join(root, d)));
const text = sources.map((f) => ({ file: path.relative(root, f), body: readFileSync(f, 'utf8') }));

const BANNED: readonly (readonly [RegExp, string])[] = [
  [/\bcompliant\b/i, 'rule 2 and 9: never "compliant" (advance rent, data protection)'],
  [/\bcertified\b/i, 'rule 9: never "certified"'],
  [/\bevict(ion|ions|ed)?\b/i, 'rule 3: no eviction promises'],
  [/legally binding/i, 'rule 3: not until counsel confirms'],
  [/court[- ]ready/i, 'rule 3: not until counsel confirms'],
  [/\bguarantee(d|s)?\b/i, 'rule 5: no guarantees'],
  [/bank[- ]grade/i, 'rule 5: no "bank-grade"'],
  [/unhackable/i, 'rule 5'],
  [/\bstart collecting (today|now)\b/i, 'rule 1: live collection waits for OQ-03'],
  [/\b(lockout|lock out|cut off (the )?(water|power|light))\b/i, 'CLAUDE.md section 7: never'],
  [/\btestimonial/i, 'rule 4: no testimonials until real ones exist'],
  [/\b(two|2|three|3)[- ]year advance/i, 'rule 2: never sell an over-cap advance'],
  [
    /\b(12|twelve|24|twenty-four)[- ]months?['’]? (advance|ahead|upfront)/i,
    'rule 2: examples stay at six months or less',
  ],
  [
    /\b\d{2,3}\s?%\s+(collection|auto-?match|of (payments|rent))/i,
    'rule 4: PRD metrics are targets, not results',
  ],
  [/(collection|match) rate of \d/i, 'rule 4'],
  [/\/logos?\//i, 'rule 6: no third-party logos'],
];

describe('M17 claims: the site says only what is true (M17 plan section 4)', () => {
  it('reads the site’s copy', () => {
    expect(text.length).toBeGreaterThan(10);
  });

  it.each(BANNED.map(([pattern, why]) => [String(pattern), pattern, why] as const))(
    'never %s',
    (_, pattern, why) => {
      const hits = text.filter(({ body }) => pattern.test(body)).map(({ file }) => file);
      expect(hits, why).toEqual([]);
    },
  );

  it('labels the commercial portal and the fuller owner view as later (rule 8)', () => {
    const all = text.map((t) => t.body).join('\n');
    for (const later of [
      /Commercial tenant portal \(coming later\)/,
      /A fuller owner view is coming later/,
      /USSD option is planned for later/,
    ])
      expect(all).toMatch(later);
    // Any mention of the portal, a USSD channel or local languages sits next to its label.
    for (const { file, body } of text)
      for (const line of body.split('\n'))
        if (/tenant portal|USSD|Twi|Hausa/.test(line)) expect(line, file).toMatch(/later/i);
  });

  it('marks every sample figure as sample data (rule 4)', () => {
    const cards = readFileSync(path.join(root, 'components', 'product-cards.tsx'), 'utf8');
    // Each card that shows a figure (an amount, a date, a receipt number) carries its own label.
    const withFigures = cards
      .split(/^export function /m)
      .slice(1)
      .filter((card) => /GH₵|RCP-|\b20\d\d\b/.test(card));
    expect(withFigures.length).toBeGreaterThanOrEqual(3);
    for (const card of withFigures)
      expect(card, card.slice(0, card.indexOf('('))).toMatch(/<SampleTag\b|sample-tag|· sample/);
    const footer = readFileSync(path.join(root, 'components', 'site-footer.tsx'), 'utf8');
    expect(footer).toMatch(/sample data, not customer results/);
  });

  it('says rent settles to the owner and the platform never holds it (D1)', () => {
    const home = readFileSync(path.join(root, 'content', 'home.ts'), 'utf8');
    expect(home).toMatch(/We never hold it/);
    expect(home).toMatch(/never touches us/);
  });
});
