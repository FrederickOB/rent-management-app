import {
  colours as tokenColours,
  font,
  MIN_TOUCH_TARGET,
  radius,
  space,
  type,
  type ColourTokens,
  type TypeStep,
  type weight,
} from '@rent/tokens';
import { Platform, type TextStyle } from 'react-native';
import type { Tone } from './format';

/**
 * The tenant app's theme (ADR-017; M13 plan 4.2 and 4.7): the shared tokens in React Native's
 * terms, so the app looks like the web app and the no-login pages without sharing their
 * components. Every colour, size, corner and space the primitives in `src/ui.tsx` use comes from
 * here; `__tests__/theme.test.ts` fails when a value drifts from `packages/tokens`.
 */

/** Light mode only in this milestone (M13 decision 8): the tokens' dark values wait. */
export const colours: ColourTokens = tokenColours.light;

export { MIN_TOUCH_TARGET, radius, space };

/** The two weights, as React Native writes them. Emphasis is semibold; nothing is bold. */
export const fontWeight = { regular: '400', semibold: '600' } as const satisfies Record<
  keyof typeof weight,
  TextStyle['fontWeight']
>;

/** One size and line height per step of the type scale. */
export const text = Object.fromEntries(
  Object.entries(type).map(([step, { size, lineHeight }]) => [
    step,
    { fontSize: size, lineHeight },
  ]),
) as Readonly<Record<TypeStep, { readonly fontSize: number; readonly lineHeight: number }>>;

/**
 * The phone's own font (M13 decision 9): San Francisco on Apple, Roboto on Android, left to the
 * platform. On the web, the system stack the no-login pages use, so nothing downloads on 3G.
 */
export const fontFamily: string | undefined = Platform.OS === 'web' ? font.system : undefined;

/** Money and other figures line up: tabular figures wherever the font has them. */
export const figures: TextStyle = { fontVariant: ['tabular-nums'] };

/** A status's fill and the text on it (paid and signed; waiting; over). */
export const tones: Readonly<Record<Tone, { readonly fill: string; readonly ink: string }>> = {
  ok: { fill: colours.successSoft, ink: colours.successSoftForeground },
  waiting: { fill: colours.warningSoft, ink: colours.warningSoftForeground },
  past: { fill: colours.neutralSoft, ink: colours.neutralSoftForeground },
};

/** The one offline banner (M13 plan 4.7): cached figures, a list last fetched, a queued request. */
export const offline = {
  fill: colours.infoSoft,
  ink: colours.infoSoftForeground,
  edge: colours.info,
} as const;

/**
 * What a pressed control shows instead of fading, so its words never lose contrast. Android also
 * gets its ripple.
 */
export const pressed = {
  primary: colours.neutralSoftForeground,
  quiet: colours.border,
  row: colours.muted,
} as const;

/**
 * Text and fill pairs the tenant app uses beyond the tokens' own list (`TEXT_PAIRS`), each held to
 * WCAG AA (4.5 to 1) by the theme test.
 */
export const APP_TEXT_PAIRS: readonly (readonly [text: string, fill: string, where: string])[] = [
  [colours.foreground, colours.card, 'body text on a card or list'],
  [colours.mutedForeground, colours.card, 'quieter text on a card'],
  [colours.foreground, colours.infoSoft, 'your own message'],
  [colours.mutedForeground, colours.infoSoft, 'the time on your own message'],
  [colours.destructive, colours.infoSoft, 'a message of yours that was not sent'],
  [colours.infoSoftForeground, colours.infoSoft, 'the offline banner'],
  [colours.primaryForeground, pressed.primary, 'a pressed primary button'],
  [colours.secondaryForeground, pressed.quiet, 'a pressed quiet button'],
  [colours.foreground, pressed.row, 'a pressed list row'],
  [colours.destructive, colours.card, 'a problem on a card'],
  [colours.destructive, colours.background, 'a problem on the page'],
  [colours.foreground, colours.muted, 'a chosen option'],
];
