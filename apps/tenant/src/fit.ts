import { type as scale } from '@rent/tokens';

/**
 * About how wide a line is, in ems of a semibold system font with tabular figures: capitals are
 * wide, punctuation narrow, digits and the rest in between. Kept a little generous, so a figure
 * said to fit does.
 */
function ems(line: string): number {
  let total = 0;
  for (const character of line)
    total += /[.,:;'’ ]/.test(character) ? 0.3 : /[A-Z]/.test(character) ? 0.75 : 0.64;
  return total;
}

/** The sizes a hero's figure may take, largest first (ADR-018). */
const FIGURE_STEPS = ['hero', 'figure', 'title'] as const;
export type FigureStep = (typeof FIGURE_STEPS)[number];

/**
 * The largest size at which a hero's figure stays on one line of `available` points: 48 on most
 * phones, 36 on a 5-inch screen or for a long amount, 24 at worst. Layout only: it reads the
 * figure's characters, never its value.
 */
export function figureStep(line: string, available: number): FigureStep {
  const width = ems(line);
  return FIGURE_STEPS.find((step) => width * scale[step].size <= available) ?? 'title';
}
