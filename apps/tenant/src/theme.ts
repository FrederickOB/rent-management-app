import {
  colours as tokenColours,
  font,
  MIN_TOUCH_TARGET,
  radius,
  shadow,
  space,
  type,
  type ColourTokens,
  type ShadowStep,
  type TypeStep,
  type weight,
} from '@rent/tokens';
import { Platform, type TextStyle, type ViewStyle } from 'react-native';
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

/**
 * Codes a person reads out or copies (M14 decision 6): a receipt number, a payment reference. The
 * phone's own monospace, so nothing downloads; on the web, the stack the no-login pages use.
 */
export const monoFamily: string =
  Platform.OS === 'web' ? font.mono : Platform.OS === 'ios' ? 'Menlo' : 'monospace';

/**
 * A code that leads a card, with emphasis. Android's own monospace has one weight and draws
 * semibold as regular; only asking for bold makes it heavier (seen on the M14 phone run). Menlo
 * draws semibold with its bold face, so the two phones now match. Nothing else in the app is bold.
 */
export const monoEmphasis: TextStyle['fontWeight'] =
  Platform.OS === 'android' ? '700' : fontWeight.semibold;

/** Money and other figures line up: tabular figures wherever the font has them. */
export const figures: TextStyle = { fontVariant: ['tabular-nums'] };

/**
 * Depth (ADR-018 point 4), in each platform's own terms: a shadow on Apple, elevation on Android,
 * the tokens' CSS value on the web. In this app a hero has it and, since M15, the tab bar's dock
 * (ADR-019 point 5).
 */
function depthOf(step: ShadowStep): ViewStyle {
  const { css, native } = shadow[step];
  if (Platform.OS === 'web') return { boxShadow: css };
  return {
    shadowColor: native.colour,
    shadowOpacity: native.opacity,
    shadowRadius: native.radius,
    shadowOffset: { width: 0, height: native.offsetY },
    elevation: native.elevation,
  };
}
export const depth: Readonly<Record<ShadowStep, ViewStyle>> = {
  sheet: depthOf('sheet'),
  raised: depthOf('raised'),
};

/**
 * A hero (ADR-018): the evergreen block a screen leads with when one figure matters most, such as
 * rent that is due. `quiet` is for its labels; `line` is a rule drawn on it, never behind text.
 */
export const hero = {
  fill: colours.hero,
  ink: colours.heroForeground,
  quiet: colours.heroMutedForeground,
  line: colours.heroTrack,
} as const;

/**
 * The lighter end of a hero's gradient (ADR-019 point 6). The gradient is a drawing over the
 * hero's own fill, and the hero's two text colours are held against this, its lightest point.
 */
export const heroGlow = colours.heroGlow;

/**
 * Gold, for the one action a hero exists for (M14 decision 2) and, since M15, the disc under the
 * chosen tab on the evergreen dock (ADR-019 point 7, the founder's choice). Nowhere else.
 */
export const highlight = { fill: colours.highlight, ink: colours.highlightForeground } as const;

/** The solid lower edge that action stands on, and sinks onto when pressed (ADR-019 point 7). */
export const highlightEdge = colours.highlightEdge;

/**
 * The four tints (ADR-018's avatar colours): the disc behind a person's or a landlord's initials,
 * and the tiles that open Home's other places. Each carries the dark text that reads on it.
 */
export const tints = {
  mint: { fill: colours.avatarMint, ink: colours.avatarMintForeground },
  sand: { fill: colours.avatarSand, ink: colours.avatarSandForeground },
  sky: { fill: colours.avatarSky, ink: colours.avatarSkyForeground },
  rose: { fill: colours.avatarRose, ink: colours.avatarRoseForeground },
} as const;

export type Tint = keyof typeof tints;

/** Mint: the tile behind an icon, and the pill behind the chosen tab's icon. */
export const soft = { fill: colours.primarySoft, ink: colours.primarySoftForeground } as const;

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
  // The deeper gold of the tokens' ageing ramp: the nearest token to gold, pressed.
  highlight: colours.ageing2,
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
  [hero.ink, hero.fill, 'a figure on a hero'],
  [hero.quiet, hero.fill, 'a label on a hero'],
  [highlight.ink, highlight.fill, 'the one action on a hero'],
  [highlight.ink, pressed.highlight, 'that action, pressed'],
  [soft.ink, soft.fill, 'an icon on its mint tile'],
  [colours.secondaryForeground, colours.secondary, 'an icon button'],
  [colours.mutedForeground, colours.card, 'quieter words on a card'],
  [colours.primary, colours.card, 'words that open something, on a card'],
  [colours.primary, pressed.row, 'those words, pressed'],
  // M15 (ADR-019).
  [hero.ink, heroGlow, 'a figure on a hero, where its gradient is lightest'],
  [hero.quiet, heroGlow, 'a label on a hero, where its gradient is lightest'],
  [hero.ink, hero.fill, 'the greeting on Home’s band'],
  [highlight.ink, highlight.fill, 'the chosen tab’s icon on its gold disc'],
  [hero.ink, hero.fill, 'the chosen tab’s name on the dock'],
  [hero.quiet, hero.fill, 'the other tabs’ icons and names on the dock'],
  [colours.foreground, soft.fill, 'a figure on the mint wash of a card with nothing due'],
  [colours.mutedForeground, soft.fill, 'quieter text on that wash'],
  [colours.primary, soft.fill, 'the main action’s colour on that wash'],
  ...Object.entries(tints).flatMap(
    ([name, tint]) =>
      [
        [tint.ink, tint.fill, `the words on a ${name} tile, and initials on a ${name} disc`],
        [tint.ink, colours.card, `the icon on a ${name} tile’s white disc`],
        [tint.ink, pressed.row, `the words on a ${name} tile, pressed`],
      ] as const,
  ),
];
