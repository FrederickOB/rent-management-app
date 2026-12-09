/**
 * Type, space, corners and touch targets (ADR-017; M13 plan 4.2). Plain numbers in CSS pixels, which
 * are also React Native's density-independent points, so the web app, the no-login pages and the
 * tenant app read the same values.
 */

/**
 * Eight sizes, each with its line height. Nothing in the product sets a size outside this list.
 * The last two are for the one figure a hero leads with (ADR-018).
 */
export const type = {
  caption: { size: 12, lineHeight: 16 },
  body: { size: 14, lineHeight: 20 },
  bodyLarge: { size: 16, lineHeight: 24 },
  heading: { size: 20, lineHeight: 28 },
  title: { size: 24, lineHeight: 32 },
  display: { size: 30, lineHeight: 38 },
  figure: { size: 36, lineHeight: 40 },
  hero: { size: 48, lineHeight: 52 },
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

/** Corners: controls; cards and overlays; the content sheet and heroes; fully round badges (ADR-018). */
export const radius = { control: 10, card: 16, sheet: 20, pill: 999 } as const;

/**
 * Depth, in three places only: the content sheet, a hero and the current menu entry (ADR-018).
 * Cards inside the sheet keep a hairline and no shadow. Each has its CSS value and React Native's.
 */
export const shadow = {
  sheet: {
    css: '0 1px 2px rgb(14 27 24 / 0.04), 0 8px 24px rgb(14 27 24 / 0.06)',
    native: { colour: '#0E1B18', opacity: 0.08, radius: 16, offsetY: 6, elevation: 3 },
  },
  raised: {
    css: '0 1px 2px rgb(14 27 24 / 0.08), 0 2px 6px rgb(14 27 24 / 0.06)',
    native: { colour: '#0E1B18', opacity: 0.1, radius: 6, offsetY: 2, elevation: 2 },
  },
} as const;

export type ShadowStep = keyof typeof shadow;

/**
 * Motion (ADR-019): how long a thing takes to arrive, answer a touch or move to a new place, in
 * milliseconds, and the two curves it follows, as the four numbers of a cubic bezier. `settle`
 * slows into place; `overshoot` passes its place a little and comes back, for the tab bar's pill.
 * `stagger` is the gap between one arriving card and the next. Nothing runs longer than `limit`,
 * and nothing loops. Only transforms and opacity move, never a figure.
 */
export const motion = {
  duration: { fast: 150, base: 300, slow: 500 },
  curve: { settle: [0.2, 0.8, 0.2, 1], overshoot: [0.3, 1.4, 0.5, 1] },
  stagger: 80,
  limit: 800,
} as const;

export type MotionDuration = keyof typeof motion.duration;
export type MotionCurve = keyof typeof motion.curve;

/** The least height and width of anything a finger presses (WCAG 2.2 AAA 2.5.5; Apple's 44 points). */
export const MIN_TOUCH_TARGET = 44;
