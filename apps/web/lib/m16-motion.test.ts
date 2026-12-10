import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { motion } from '@rent/tokens';
import { describe, expect, it } from 'vitest';
import {
  arrives,
  FLOORS_COOKIE,
  floorsCookie,
  floorsSeen,
  forgetSeenCookie,
  LEAN_DEGREES,
  leanAngles,
  parseSeen,
  prefersReducedMotion,
  REDUCED_MOTION,
  rise,
  SEEN_COOKIE,
  seenCookie,
} from './motion';
import { BUILDING, buildingFloors } from './setup-building';

// M16 part c (ADR-020; plan 4.3 and 6): what may move in the web app, read from the stylesheet's
// motion block and from the source, and the pure answers lib/motion gives. What a browser then
// does with them is e2e/m16-motion.spec.ts.

const root = fileURLToPath(new URL('../', import.meta.url));
const stylesheet = readFileSync(join(root, 'app/globals.css'), 'utf8');

const START = '---- Motion and depth';
const END = '/* ---- End of motion ---- */';
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '');

/** The stylesheet's motion block, and the stylesheet around it, both without comments. */
const block = withoutComments(
  stylesheet.slice(
    stylesheet.indexOf('*/', stylesheet.indexOf(START)) + 2,
    stylesheet.indexOf(END),
  ),
);
const outside = withoutComments(
  stylesheet.slice(0, stylesheet.lastIndexOf('/*', stylesheet.indexOf(START))) +
    stylesheet.slice(stylesheet.indexOf(END) + END.length),
);

/** The text between the brace at `open` and the brace that closes it. */
function braced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') depth -= 1;
    if (depth === 0) return text.slice(open + 1, i);
  }
  throw new Error('unclosed block');
}

/** Each `<at-rule> <name> { … }` in the text: its name and its body. */
function named(text: string, rule: '@keyframes' | '@utility'): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of text.matchAll(new RegExp(`${rule}\\s+([a-z0-9-]+)\\s*\\{`, 'g')))
    found.set(match[1]!, braced(text, match.index + match[0].length - 1));
  return found;
}

/** The property names declared anywhere in a rule's body. */
const properties = (body: string): string[] =>
  [...body.matchAll(/(?:^|[;{}])\s*(--[a-z0-9-]+|[a-z-]+)\s*:[^;{}]+(?=;|\})/g)].map((m) => m[1]!);

const keyframes = named(block, '@keyframes');
const utilities = named(block, '@utility');
const reduced = braced(block, block.indexOf('{', block.indexOf(`@media ${REDUCED_MOTION}`)));

/** The web app's own source: pages, components and helpers; not tests, not the stylesheet. */
function sourceFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) ? [path] : [];
  });
}

const source = ['app', 'components', 'lib'].flatMap(sourceFiles).map((path) => ({
  path: relative('.', path),
  text: readFileSync(join(root, path), 'utf8'),
}));

/** Every opening JSX tag in a file that mentions `needle`, whole, braces and all. */
function tagsMentioning(text: string, needle: string): string[] {
  const tags: string[] = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    let start = at;
    while (start > 0 && !/^<[A-Za-z]/.test(text.slice(start, start + 2))) start -= 1;
    let depth = 0;
    let end = start;
    for (; end < text.length; end += 1) {
      if (text[end] === '{') depth += 1;
      if (text[end] === '}') depth -= 1;
      if (text[end] === '>' && depth === 0) break;
    }
    tags.push(text.slice(start, end + 1));
  }
  return tags;
}

const ARRIVALS = ['motion-lead', 'motion-rise', 'motion-rise-each', 'motion-grow', 'motion-drop'];

describe('M16 ADR-020 only transform and opacity', () => {
  it('holds the keyframes this file expects to read', () => {
    expect([...keyframes.keys()].sort()).toEqual([
      'motion-drop',
      'motion-fade-in',
      'motion-fade-out',
      'motion-grow',
      'motion-lead',
      'motion-rise',
    ]);
  });

  it.each([...keyframes])('the keyframes %s change nothing else', (_name, body) => {
    expect(new Set(properties(body))).toSatisfy((used: Set<string>) =>
      [...used].every((property) => property === 'transform' || property === 'opacity'),
    );
    expect(properties(body).length).toBeGreaterThan(0);
  });

  it('no keyframe is written outside the motion block', () => {
    expect(outside).not.toContain('@keyframes');
    for (const file of source) expect(file.text, file.path).not.toContain('@keyframes');
  });

  it('every animation in the block plays one of its own keyframes', () => {
    const played = [...block.matchAll(/animation:\s*([a-z-]+)/g)].map((m) => m[1]!);
    expect(played.length).toBeGreaterThan(0);
    for (const name of played) expect(name === 'none' || keyframes.has(name), name).toBe(true);
  });

  it('a transition in the block eases a transform, a colour, and only on a link card its shadow', () => {
    const colours = ['color', 'background-color', 'border-color', 'text-decoration-color'];
    const allowed = new Set(['transform', 'opacity', 'fill', 'stroke', ...colours]);
    const eased = new Map<string, string[]>();
    for (const [name, body] of utilities) {
      const list = /transition-property:\s*([^;]+);/.exec(body)?.[1];
      if (list)
        eased.set(
          name,
          list.split(',').map((property) => property.trim()),
        );
    }
    expect([...eased.keys()].sort()).toEqual(['motion-lean', 'motion-press']);
    expect(eased.get('motion-press')!.filter((property) => !allowed.has(property))).toEqual([]);
    // ADR-020, consequences: the one written exception.
    expect(eased.get('motion-lean')!.filter((property) => !allowed.has(property))).toEqual([
      'box-shadow',
    ]);
    // No shorthand, which could ease `all`.
    expect(block.replace(reduced, '')).not.toMatch(/(^|[;{\s])transition:/);
  });

  it('no page brings an animation of its own', () => {
    // Overlays (tw-animate-css, opacity and transform), the two waits ADR-020 point 9 allows, and
    // the class that stops one.
    const allowed = new Set([
      'animate-in',
      'animate-out',
      'animate-pulse',
      'animate-spin',
      'animate-none',
    ]);
    for (const file of source) {
      const used = file.text.match(/\banimate-[a-z0-9[\]_-]+/g) ?? [];
      expect(
        used.filter((name) => !allowed.has(name)),
        file.path,
      ).toEqual([]);
      // A size or a position in the layout never eases (ADR-020 point 2).
      expect(file.text, file.path).not.toMatch(/\btransition-(all|\[)|\b(accordion|collapsible)-/);
      expect(file.text, file.path).not.toMatch(/\banimation(Name|Duration)?\s*:/);
    }
  });

  it('nothing in the block loops', () => {
    expect(block).not.toMatch(/infinite|animation-iteration-count/);
  });
});

describe('M16 ADR-020 reduced motion', () => {
  it('one rule in the stylesheet decides it', () => {
    expect(withoutComments(stylesheet).split('prefers-reduced-motion').length - 1).toBe(1);
    expect(outside).not.toContain('prefers-reduced-motion');
  });

  it('turns off every animation and every transition, the overlays and placeholders included', () => {
    const everything = /\*,\s*\*::before,\s*\*::after\s*\{([^}]*)\}/.exec(reduced)?.[1] ?? '';
    expect(everything).toMatch(/animation:\s*none\s*!important/);
    expect(everything).toMatch(/transition:\s*none\s*!important/);
  });

  it('turns off the page transition, which no element selector reaches', () => {
    const pseudo = /((?:::view-transition[^{]*)+)\{([^}]*)\}/.exec(reduced);
    expect(pseudo?.[2]).toMatch(/animation:\s*none\s*!important/);
    for (const part of ['group', 'image-pair', 'old', 'new'])
      expect(pseudo?.[1]).toContain(`::view-transition-${part}(*)`);
  });

  it('names every state that moves an element, so none sinks, lifts or leans', () => {
    const states: string[] = [];
    for (const [name, body] of utilities)
      for (const match of body.matchAll(
        /&:([a-z-]+)[^{},]*(?:,\s*&:([a-z-]+)[^{},]*)*\{[^}]*transform:/g,
      )) {
        const selector = match[0].slice(0, match[0].indexOf('{'));
        for (const state of selector.matchAll(/&:([a-z-]+)/g)) states.push(`.${name}:${state[1]}`);
      }
    expect(states.sort()).toEqual([
      '.motion-lean:focus-visible',
      '.motion-lean:focus-within',
      '.motion-lean:hover',
      '.motion-press:active',
    ]);
    const still = /((?:\.motion-[^{]*)+)\{([^}]*)\}/.exec(reduced);
    expect(still?.[2]).toMatch(/transform:\s*none\s*!important/);
    for (const state of states) expect(still?.[1]).toContain(state);
  });

  it('script asks in one place, and it is the same question', () => {
    expect(withoutComments(stylesheet)).toContain(`@media ${REDUCED_MOTION}`);
    const asking = source.filter((file) => /prefers-reduced-motion|matchMedia\(/.test(file.text));
    expect(asking.map((file) => file.path)).toEqual(['lib/motion.ts']);
    // On the server there is no one to ask: nothing is assumed, and the stylesheet still decides.
    expect(prefersReducedMotion()).toBe(false);
  });

  it('the pointer tilt is not followed for a person who asked for less motion', () => {
    const pointer = source.find((file) => file.path === 'components/motion.tsx')!.text;
    expect(pointer).toMatch(/prefersReducedMotion\(\)/);
  });
});

describe('M16 ADR-020 the web’s motion properties equal packages/tokens', () => {
  const declared = new Map(
    [...(/:root\s*\{([^}]*)\}/.exec(block)?.[1] ?? '').matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)].map(
      (match) => [match[1]!, match[2]!.trim()],
    ),
  );

  it.each([
    ['--motion-fast', `${motion.duration.fast}ms`],
    ['--motion-base', `${motion.duration.base}ms`],
    ['--motion-slow', `${motion.duration.slow}ms`],
    ['--motion-settle', `cubic-bezier(${motion.curve.settle.join(', ')})`],
    ['--motion-overshoot', `cubic-bezier(${motion.curve.overshoot.join(', ')})`],
    ['--motion-stagger', `${motion.stagger}ms`],
    ['--motion-limit', `${motion.limit}ms`],
  ])('%s is %s', (name, value) => {
    expect(declared.get(name)).toBe(value);
  });

  it('declares nothing else, and the first block is left to the colour and radius parity test', () => {
    expect(declared.size).toBe(7);
    expect(/:root\s*\{([^}]*)\}/.exec(stylesheet)?.[1]).not.toContain('--motion-');
  });

  it('no duration or curve in the block is written out: each is a token', () => {
    const rules = block.replace(/:root\s*\{[^}]*\}/, '');
    expect(rules).not.toMatch(/\b\d+(\.\d+)?m?s\b/);
    expect(rules).not.toMatch(/cubic-bezier|ease-in|ease-out|linear/);
  });

  it('a staggered arrival has settled inside the limit, however many cards there are', () => {
    const waits = [...block.matchAll(/animation-delay:\s*([^;]+);/g)].map((m) =>
      m[1]!.replace(/\s+/g, ' '),
    );
    expect(waits.length).toBeGreaterThan(0);
    for (const wait of waits)
      expect(wait).toBe(
        'min( calc(var(--motion-order, 0) * var(--motion-stagger)), calc(var(--motion-limit) - var(--motion-base)) )',
      );
    // Each of those plays for the base time, so the last ends at the limit at the latest.
    for (const name of ['motion-rise', 'motion-rise-each', 'motion-drop'])
      expect(utilities.get(name)).toMatch(/animation:\s*motion-[a-z]+ var\(--motion-base\)/);
    expect(motion.duration.slow).toBeLessThanOrEqual(motion.limit);
  });
});

describe('M16 ADR-020 an arrival plays once per sign-in', () => {
  it('an arrival class moves nothing outside an element marked as arriving', () => {
    for (const name of ARRIVALS) {
      const body = utilities.get(name) ?? '';
      const gated = body.match(/:where\(\[data-arriving\]\)[^{]*\{[^}]*animation:/g) ?? [];
      expect(gated.length, name).toBe(1);
      expect(body.split('animation:').length - 1, name).toBe(1);
    }
  });

  it('only components/motion.tsx marks an element as arriving', () => {
    const marking = source.filter((file) => file.text.includes('data-arriving='));
    expect(marking.map((file) => file.path)).toEqual(['components/motion.tsx']);
  });

  it('plays when the cookie does not name it, and not once it does', () => {
    expect(arrives(parseSeen(undefined), 'home')).toBe(true);
    expect(arrives(parseSeen('home'), 'home')).toBe(false);
    expect(arrives(parseSeen('home'), 'step-company')).toBe(true);
    expect(arrives(parseSeen('home.step-company'), 'step-company')).toBe(false);
  });

  it('reads only arrivals it knows from the cookie, each once', () => {
    expect(parseSeen('home.home.step-owners')).toEqual(['home', 'step-owners']);
    expect(parseSeen('home.<script>.step-.step-UPPER.other')).toEqual(['home']);
    expect(parseSeen('')).toEqual([]);
    expect(parseSeen(null)).toEqual([]);
  });

  it('writes a session cookie: it ends with the browser session, and holds no person or figure', () => {
    const cookie = seenCookie(['home', 'step-property'], true);
    expect(cookie).toBe(`${SEEN_COOKIE}=home.step-property; Path=/; SameSite=Lax; Secure`);
    expect(cookie).not.toMatch(/Max-Age|Expires/i);
    expect(seenCookie(['home'], false)).toBe(`${SEEN_COOKIE}=home; Path=/; SameSite=Lax`);
    expect(
      parseSeen(seenCookie(['home', 'step-leases'], false).split(';')[0]!.split('=')[1]),
    ).toEqual(['home', 'step-leases']);
  });

  it('is forgotten on the sign-in pages and at sign-out', () => {
    expect(forgetSeenCookie(false)).toBe(`${SEEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`);
    expect(forgetSeenCookie(true)).toMatch(/; Secure$/);
    const text = (path: string) => source.find((file) => file.path === path)!.text;
    expect(text('app/(auth)/layout.tsx')).toContain('<ForgetArrivals />');
    expect(text('components/sign-out-button.tsx')).toContain('forgetArrivals()');
  });
});

describe('M16 ADR-020 the set-up building gains a floor once', () => {
  const company = '019a3000-0000-7000-8000-000000000004';

  it('remembers the floors seen in place, for one company', () => {
    expect(floorsCookie(company, 3, false)).toBe(
      `${FLOORS_COOKIE}=${company}:3; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
    expect(floorsSeen(`${company}:3`, company)).toBe(3);
    expect(floorsSeen(`${company}:3`, '019a3000-0000-7000-8000-000000000005')).toBe(0);
  });

  it('reads nothing from a value it did not write', () => {
    for (const value of [
      undefined,
      null,
      '',
      company,
      `${company}:`,
      `${company}:x`,
      `${company}:3:1`,
      `${company}:300`,
    ])
      expect(floorsSeen(value, company), String(value)).toBe(0);
    expect(floorsCookie('not an id; Path=/evil', 2, false)).toBeNull();
    expect(floorsCookie(company, -1, false)).toBeNull();
    expect(floorsCookie(company, 1.5, false)).toBeNull();
  });

  it('draws a floor for each step, the lowest ones solid for the steps done', () => {
    const { floors, ground } = buildingFloors(5, 3);
    expect(floors.map((floor) => floor.solid)).toEqual([true, true, true, false, false]);
    expect(floors.map((floor) => floor.index)).toEqual([0, 1, 2, 3, 4]);
    expect(ground).toBeNull();
  });

  it('stands the outlines on the ground when no step is done', () => {
    const { floors, ground } = buildingFloors(6, 0);
    expect(floors.every((floor) => !floor.solid)).toBe(true);
    expect(ground).toMatch(/^M/);
  });

  it('keeps counts inside what it can draw, and draws nothing for a count that is not one', () => {
    expect(buildingFloors(4, 9).floors.filter((floor) => floor.solid)).toHaveLength(4);
    expect(buildingFloors(4, -2).floors.filter((floor) => floor.solid)).toHaveLength(0);
    expect(buildingFloors(40, 40).floors).toHaveLength(BUILDING.most);
    expect(buildingFloors(0, 0).floors).toEqual([]);
    expect(buildingFloors(2.5, 1).floors).toEqual([]);
    expect(buildingFloors(Number.NaN, 1).floors).toEqual([]);
  });

  it('is taller by one floor’s height for each step, and each floor sits on the one below', () => {
    const height = (total: number) => Number(buildingFloors(total, 0).viewBox.split(' ')[3]);
    expect(height(6) - height(5)).toBe(BUILDING.floor);
    const tops = buildingFloors(4, 4).floors.map((floor) =>
      Number(/^M\d+ (\d+)/.exec(floor.left)![1]),
    );
    expect(tops).toEqual([...tops].sort((a, b) => b - a));
    expect(tops[0]! - tops[1]!).toBe(BUILDING.floor);
  });

  it('is decoration: hidden from screen readers, with the count beside it in words', () => {
    const drawing = source.find((file) => file.path === 'components/setup-building.tsx')!.text;
    expect(drawing).toContain('aria-hidden="true"');
    expect(drawing).not.toMatch(/<text|<title/);
    // ADR-020 point 7: gold gains no place.
    expect(drawing).not.toMatch(/highlight|gold|accent|warning/);
  });
});

describe('M16 CLAUDE.md 4 a figure never animates', () => {
  it('no element that holds a figure carries an arrival', () => {
    const holders = source.flatMap((file) =>
      ['data-testid="figure-value"', 'tabular-nums', 'formatMoney(', 'formatMinor('].flatMap(
        (needle) => tagsMentioning(file.text, needle).map((tag) => ({ path: file.path, tag })),
      ),
    );
    expect(holders.length).toBeGreaterThan(10);
    for (const { path, tag } of holders) expect(tag, path).not.toMatch(/motion-|\brise\(/);
  });

  it('a bar’s fill grows; it is an empty element, and its figure is beside it in text', () => {
    const growing = source.filter((file) => file.text.includes('motion-grow'));
    expect(growing.map((file) => file.path)).toEqual(['components/bars.tsx']);
    const tags = tagsMentioning(growing[0]!.text, 'motion-grow');
    expect(tags).toHaveLength(3);
    for (const tag of tags) expect(tag).toMatch(/^<span[\s\S]*\/>$/);
  });

  it('a card rises as a whole: what it is given is a class and its place, never its content', () => {
    expect(rise(2, 'flex flex-col')).toEqual({
      className: 'flex flex-col motion-rise',
      style: { '--motion-order': 2 },
    });
    expect(rise(0)).toEqual({ className: 'motion-rise', style: { '--motion-order': 0 } });
    expect(rise(-3).style).toEqual({ '--motion-order': 0 });
    expect(rise(1.9).style).toEqual({ '--motion-order': 1 });
  });

  it('no keyframe or utility writes content, a counter or a number', () => {
    expect(block).not.toMatch(/content:|counter-|@property|font-/);
  });
});

describe('M16 ADR-020 a link card leans toward the pointer', () => {
  const box = { left: 100, top: 200, width: 300, height: 100 };

  it('is flat with the pointer at its middle', () => {
    expect(leanAngles(box, 250, 250)).toEqual({ x: 0, y: 0 });
  });

  it('leans by at most three degrees, at its edges', () => {
    expect(LEAN_DEGREES).toBe(3);
    expect(leanAngles(box, 100, 200)).toEqual({ x: 3, y: -3 });
    expect(leanAngles(box, 400, 300)).toEqual({ x: -3, y: 3 });
    expect(leanAngles(box, 250, 200)).toEqual({ x: 3, y: 0 });
  });

  it('leans no further for a pointer beyond its edge', () => {
    expect(leanAngles(box, 9000, -9000)).toEqual({ x: 3, y: 3 });
  });

  it('is in tenths of a degree, and flat for a card with no size', () => {
    expect(leanAngles(box, 175, 225)).toEqual({ x: 1.5, y: -1.5 });
    expect(leanAngles({ left: 0, top: 0, width: 0, height: 10 }, 5, 5)).toEqual({ x: 0, y: 0 });
  });

  it('the stylesheet leans only where a pointer can hover, and lifts for focus without leaning', () => {
    const lean = utilities.get('motion-lean')!;
    const hover = braced(lean, lean.indexOf('{', lean.indexOf('@media (hover: hover)')));
    expect(hover).toMatch(/perspective\(/);
    expect(lean.replace(hover, '')).not.toMatch(/perspective|rotate/);
    expect(lean.replace(hover, '')).toMatch(
      /&:focus-visible,\s*&:focus-within\s*\{[^}]*translateY\(-2px\)/,
    );
  });
});
