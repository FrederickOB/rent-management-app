import { colours, type ColourTokens, type Mode } from './colours';
import { radius, shadow } from './scale';

/** `mutedForeground` becomes `--muted-foreground`, the name shadcn's components read. */
export function cssName(token: string): string {
  return `--${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}

/**
 * The run-time brand tokens. A stylesheet built from the tokens leaves them out when the app sets
 * them itself from the company profile (AD-01).
 */
export const BRAND_TOKENS: readonly (keyof ColourTokens)[] = [
  'brand',
  'brandForeground',
  'brandAccent',
  'brandAccentForeground',
];

/**
 * One mode's colours as CSS custom properties, in the tokens' own order: the lines that go inside
 * `:root { … }` (or a dark-mode rule). The web stylesheet and the no-login pages' stylesheet are
 * checked against this, so the three apps cannot drift.
 */
export function cssColourVariables(
  mode: Mode,
): readonly (readonly [name: string, value: string])[] {
  return Object.entries(colours[mode]).map(([token, value]) => [cssName(token), value] as const);
}

/** The corner tokens as CSS custom properties, in pixels. */
export function cssRadiusVariables(): readonly (readonly [name: string, value: string])[] {
  return [
    ['--radius-control', `${radius.control}px`],
    ['--radius-card', `${radius.card}px`],
    ['--radius-sheet', `${radius.sheet}px`],
    ['--radius-pill', `${radius.pill}px`],
  ];
}

/** The shadows as CSS custom properties (ADR-018). */
export function cssShadowVariables(): readonly (readonly [name: string, value: string])[] {
  return [
    ['--shadow-sheet', shadow.sheet.css],
    ['--shadow-raised', shadow.raised.css],
  ];
}

/** Declarations joined for a stylesheet, one per line, with the given indent. */
export function cssDeclarations(
  variables: readonly (readonly [name: string, value: string])[],
  indent = '  ',
): string {
  return variables.map(([name, value]) => `${indent}${name}: ${value};`).join('\n');
}
