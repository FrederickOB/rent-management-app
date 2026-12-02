/**
 * Type, space, corners and touch targets (ADR-017; M13 plan 4.2). Plain numbers in CSS pixels, which
 * are also React Native's density-independent points, so the web app, the no-login pages and the
 * tenant app read the same values.
 */

/** Six sizes, each with its line height. Nothing in the product sets a size outside this list. */
export const type = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 14, lineHeight: 20 },
  bodyLarge: { size: 16, lineHeight: 24 },
  heading: { size: 20, lineHeight: 28 },
  title: { size: 24, lineHeight: 32 },
  display: { size: 30, lineHeight: 38 },
} as const;

export type TypeStep = keyof typeof type;

/** Two weights. Emphasis is semibold; nothing is bold or light. */
export const weight = { regular: 400, semibold: 600 } as const;

/**
 * The web app loads Inter (self-hosted); the no-login pages and the tenant app use the phone's own
 * font, so nothing downloads on 3G (M13 decision 9). Money and other columns of figures use tabular
 * figures wherever the font has them.
 */
export const font = {
  web: "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  system: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
} as const;

/** Every gap and padding is a multiple of this. */
export const SPACE_UNIT = 4;

/** `space(4)` is 16. Whole steps only, so nothing lands off the 4-pixel grid. */
export function space(steps: number): number {
  if (!Number.isInteger(steps) || steps < 0)
    throw new Error(`Spacing is a whole number of ${SPACE_UNIT}-pixel steps, not ${steps}`);
  return steps * SPACE_UNIT;
}

/** Corners: controls, cards and overlays, and fully round badges. */
export const radius = { control: 6, card: 10, pill: 999 } as const;

/** The least height and width of anything a finger presses (WCAG 2.2 AAA 2.5.5; Apple's 44 points). */
export const MIN_TOUCH_TARGET = 44;
