import { readFileSync } from 'node:fs';
import {
  BRAND_TOKENS,
  cssColourVariables,
  cssName,
  cssRadiusVariables,
  cssShadowVariables,
} from '@rent/tokens';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8');

/** The declarations of the stylesheet's first `:root { … }` block. */
function rootDeclarations(): Map<string, string> {
  const block = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  const found = new Map<string, string>();
  for (const match of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g))
    // Prettier writes hex colours in lower case; the package writes them in capitals.
    found.set(match[1]!, match[2]!.trim().toLowerCase());
  return found;
}

describe('M13 tokens parity: the web stylesheet holds packages/tokens’ values (ADR-017)', () => {
  const declared = rootDeclarations();
  const brand = new Set(BRAND_TOKENS.map(cssName));

  it.each(cssColourVariables('light').filter(([name]) => !brand.has(name)))(
    '%s is %s',
    (name, value) => {
      expect(declared.get(name)).toBe(value.toLowerCase());
    },
  );

  it.each(cssRadiusVariables())('%s is %s', (name, value) => {
    expect(declared.get(name)).toBe(value);
  });

  it('AD-01: the brand colours stay run-time values, with the platform’s defaults', () => {
    expect(declared.get('--brand-primary')).toBe('#0f766e');
    expect(declared.get('--brand-accent')).toBe('#f59e0b');
    expect(css).toContain('--color-brand: var(--brand-primary);');
  });

  it('declares no colour token the package does not have', () => {
    const known = new Set([
      ...cssColourVariables('light').map(([name]) => name),
      ...cssRadiusVariables().map(([name]) => name),
      '--brand-primary',
      '--brand-on-primary',
      '--brand-accent',
      '--brand-on-accent',
    ]);
    expect([...declared.keys()].filter((name) => !known.has(name))).toEqual([]);
  });
});

describe('M14 tokens parity: depth reaches the web stylesheet (ADR-018)', () => {
  it.each(cssShadowVariables())('%s is the package’s', (name, value) => {
    expect(css).toContain(`${name}: ${value};`);
  });

  it('maps every colour token to a Tailwind colour', () => {
    const brand = new Set(BRAND_TOKENS.map(cssName));
    for (const [name] of cssColourVariables('light').filter(([n]) => !brand.has(n)))
      expect(css, name).toContain(`--color-${name.slice(2)}: var(${name});`);
  });
});
