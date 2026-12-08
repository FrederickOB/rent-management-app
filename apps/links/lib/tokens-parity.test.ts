import {
  AA_TEXT,
  BRAND_TOKENS,
  contrast,
  cssColourVariables,
  cssName,
  cssRadiusVariables,
  shadow,
  type Mode,
} from '@rent/tokens';
import { describe, expect, it } from 'vitest';
import { baseStyles } from './styles';

/** The custom properties declared in a block's braces, with hex colours in capitals. */
function declarations(block: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g))
    found.set(match[1]!, match[2]!.trim().toUpperCase());
  return found;
}

/** The first `:root { … }`: the light values, which apply unless the phone asks for dark. */
const lightBlock = /:root\s*\{([^}]*)\}/.exec(baseStyles)?.[1] ?? '';
/** The `:root { … }` inside the dark-mode query. */
const darkBlock =
  /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}\s*\}/.exec(baseStyles)?.[1] ??
  '';
const declared: Record<Mode, Map<string, string>> = {
  light: declarations(lightBlock),
  dark: declarations(darkBlock),
};
const brand = new Set(BRAND_TOKENS.map(cssName));
const colours = (mode: Mode) => cssColourVariables(mode).filter(([name]) => !brand.has(name));

describe('M13 tokens parity: the links stylesheet holds packages/tokens’ values (ADR-017)', () => {
  it.each(colours('light'))('light: %s is %s', (name, value) => {
    expect(declared.light.get(name)).toBe(value.toUpperCase());
  });

  it.each(colours('dark'))('dark: %s is %s', (name, value) => {
    expect(declared.dark.get(name)).toBe(value.toUpperCase());
  });

  it.each(cssRadiusVariables())('%s is %s', (name, value) => {
    expect(declared.light.get(name)).toBe(value.toUpperCase());
  });

  it('declares no variable the package does not have, in either mode', () => {
    const known = new Set([
      ...colours('light').map(([name]) => name),
      ...cssRadiusVariables().map(([name]) => name),
    ]);
    expect([...declared.light.keys()].filter((name) => !known.has(name))).toEqual([]);
    expect([...declared.dark.keys()].filter((name) => !known.has(name))).toEqual([]);
  });

  it('AD-01: sets no brand colour, since the links API sends no company colours', () => {
    for (const name of brand) expect(baseStyles).not.toContain(`${name}:`);
  });

  it('follows the phone’s light or dark setting (M13 decision 8)', () => {
    expect(lightBlock).toContain('color-scheme: light dark;');
    expect(declared.dark.size).toBe(colours('dark').length);
  });

  it('reads only variables it declares, so no rule falls back to nothing in either mode', () => {
    const read = new Set([...baseStyles.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((m) => m[1]!));
    expect(read.size).toBeGreaterThan(0);
    for (const name of read) {
      expect(declared.light.has(name), name).toBe(true);
      // Corners are the same in both modes; every colour has a dark value of its own.
      if (!name.startsWith('--radius-')) expect(declared.dark.has(name), name).toBe(true);
    }
  });
});

/** Each rule's selector and body, for the rules that set both a text colour and a fill. */
function textOnFillRules(): { selector: string; text: string; fill: string }[] {
  const rules: { selector: string; text: string; fill: string }[] = [];
  for (const match of baseStyles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = match[2]!;
    const text = /(?:^|[;\s])color:\s*var\((--[a-z0-9-]+)\)/.exec(body)?.[1];
    const fill = /background(?:-color)?:\s*var\((--[a-z0-9-]+)\)/.exec(body)?.[1];
    if (text && fill) rules.push({ selector: match[1]!.trim(), text, fill });
  }
  return rules;
}

describe('NFR-A links stylesheet: text on a fill reaches 4.5 to 1 (WCAG 2.2 AA, 1.4.3)', () => {
  const rules = textOnFillRules();

  it('finds the pages’ text-on-fill rules', () => {
    // body, panels, the three tones, status pills, fields, buttons in each state.
    expect(rules.length).toBeGreaterThanOrEqual(10);
  });

  for (const mode of ['light', 'dark'] as const)
    it.each(rules)(`${mode}: $selector`, ({ text, fill }) => {
      const ratio = contrast(declared[mode].get(text)!, declared[mode].get(fill)!);
      expect(ratio).toBeGreaterThanOrEqual(AA_TEXT);
    });
});

describe('M14 tokens parity: depth reaches the links stylesheet in one place (ADR-018)', () => {
  const shadowed = [...baseStyles.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((match) => ({ selector: match[1]!.trim(), body: match[2]! }))
    .filter((rule) => /box-shadow:\s*(?!inset|\s)/.test(rule.body));

  it('the hero carries the tokens’ raised shadow, and nothing else is raised', () => {
    expect(shadowed.map((rule) => rule.selector)).toEqual(['.hero']);
    expect(shadowed[0]!.body).toContain(`box-shadow: ${shadow.raised.css};`);
  });

  it('the hero and the pay button take their colours from the tokens’ pairs', () => {
    expect(baseStyles).toMatch(
      /\.hero \{[^}]*color: var\(--hero-foreground\); background: var\(--hero\);/,
    );
    expect(baseStyles).toMatch(
      /button\.pay \{[^}]*color: var\(--highlight-foreground\); background: var\(--highlight\);/,
    );
  });
});
