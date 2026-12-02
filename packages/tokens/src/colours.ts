/**
 * The colour tokens (ADR-017; M13 plan 4.2). One set of names for the web app, the no-login pages
 * and the tenant app, in a light and a dark mode. The names follow shadcn's convention, so its
 * components read them unchanged; the status colours and the brand pair are this product's own.
 *
 * Every value is a six-digit hex colour. `src/contrast.test.ts` holds each text and fill pair to
 * WCAG 2.2 AA, so a change that makes text hard to read fails there.
 */
export interface ColourTokens {
  /** The page behind everything. */
  readonly background: string;
  /** Body text on the page. */
  readonly foreground: string;
  /** A raised surface: cards, tables, panels. */
  readonly card: string;
  readonly cardForeground: string;
  /** A floating surface: menus, popovers, dialogs. */
  readonly popover: string;
  readonly popoverForeground: string;
  /** The main action on a screen. Ink, not the company's colour (M13 decision 3). */
  readonly primary: string;
  readonly primaryForeground: string;
  /** A quieter action beside the main one. */
  readonly secondary: string;
  readonly secondaryForeground: string;
  /** Quiet fills (table headers, the current menu item) and the quieter text that goes with them. */
  readonly muted: string;
  readonly mutedForeground: string;
  /** Hover and focus fills in menus and lists. */
  readonly accent: string;
  readonly accentForeground: string;
  /** Lines between and around surfaces. Decoration: a control's edge uses `input`. */
  readonly border: string;
  /** The edge of a field. It alone marks where the field is, so it meets 3 to 1. */
  readonly input: string;
  /** The keyboard focus ring. */
  readonly ring: string;

  /** Destroys or reverses something: reverse a payment, remove a user. */
  readonly destructive: string;
  readonly destructiveForeground: string;
  /** Overdue, failed, reversed. */
  readonly destructiveSoft: string;
  readonly destructiveSoftForeground: string;

  readonly success: string;
  readonly successForeground: string;
  /** Paid, signed, confirmed. */
  readonly successSoft: string;
  readonly successSoftForeground: string;

  readonly warning: string;
  readonly warningForeground: string;
  /** Due soon, awaiting approval, an unverified rule. */
  readonly warningSoft: string;
  readonly warningSoftForeground: string;

  readonly info: string;
  readonly infoForeground: string;
  /** Neutral news: sent, scheduled. */
  readonly infoSoft: string;
  readonly infoSoftForeground: string;

  /** Draft, ended, not yet due. */
  readonly neutralSoft: string;
  readonly neutralSoftForeground: string;

  /**
   * The platform's own brand colours. A company's colours replace them at run time (AD-01), with
   * the text colour computed for whatever the company picked, so these are only the defaults.
   */
  readonly brand: string;
  readonly brandForeground: string;
  readonly brandAccent: string;
  readonly brandAccentForeground: string;
}

export type Mode = 'light' | 'dark';

export const colours: Readonly<Record<Mode, ColourTokens>> = {
  light: {
    background: '#FAFAFA',
    foreground: '#111111',
    card: '#FFFFFF',
    cardForeground: '#111111',
    popover: '#FFFFFF',
    popoverForeground: '#111111',
    primary: '#111111',
    primaryForeground: '#FFFFFF',
    secondary: '#F4F4F5',
    secondaryForeground: '#111111',
    muted: '#F4F4F5',
    mutedForeground: '#5F5F68',
    accent: '#F4F4F5',
    accentForeground: '#111111',
    border: '#E4E4E7',
    input: '#8A8A93',
    ring: '#0369A1',

    destructive: '#B91C1C',
    destructiveForeground: '#FFFFFF',
    destructiveSoft: '#FEE2E2',
    destructiveSoftForeground: '#7F1D1D',

    success: '#15803D',
    successForeground: '#FFFFFF',
    successSoft: '#DCFCE7',
    successSoftForeground: '#14532D',

    warning: '#B45309',
    warningForeground: '#FFFFFF',
    warningSoft: '#FEF3C7',
    warningSoftForeground: '#7A4A06',

    info: '#0369A1',
    infoForeground: '#FFFFFF',
    infoSoft: '#E0F2FE',
    infoSoftForeground: '#0C4A6E',

    neutralSoft: '#F4F4F5',
    neutralSoftForeground: '#3F3F46',

    brand: '#0F766E',
    brandForeground: '#FFFFFF',
    brandAccent: '#F59E0B',
    brandAccentForeground: '#111827',
  },
  dark: {
    background: '#0B0B0C',
    foreground: '#F4F4F5',
    card: '#161618',
    cardForeground: '#F4F4F5',
    popover: '#161618',
    popoverForeground: '#F4F4F5',
    primary: '#F4F4F5',
    primaryForeground: '#111111',
    secondary: '#26262B',
    secondaryForeground: '#F4F4F5',
    muted: '#1F1F23',
    mutedForeground: '#A1A1AA',
    accent: '#26262B',
    accentForeground: '#F4F4F5',
    border: '#2E2E33',
    input: '#6B6B76',
    ring: '#38BDF8',

    destructive: '#DC2626',
    destructiveForeground: '#FFFFFF',
    destructiveSoft: '#450A0A',
    destructiveSoftForeground: '#FCA5A5',

    success: '#4ADE80',
    successForeground: '#052E16',
    successSoft: '#052E16',
    successSoftForeground: '#86EFAC',

    warning: '#FBBF24',
    warningForeground: '#451A03',
    warningSoft: '#451A03',
    warningSoftForeground: '#FCD34D',

    info: '#38BDF8',
    infoForeground: '#082F49',
    infoSoft: '#082F49',
    infoSoftForeground: '#7DD3FC',

    neutralSoft: '#26262B',
    neutralSoftForeground: '#D4D4D8',

    brand: '#0F766E',
    brandForeground: '#FFFFFF',
    brandAccent: '#F59E0B',
    brandAccentForeground: '#111827',
  },
};

/** A text colour and the fill it sits on. Each must reach 4.5 to 1 (WCAG 2.2 AA, 1.4.3). */
export const TEXT_PAIRS: readonly (readonly [
  text: keyof ColourTokens,
  fill: keyof ColourTokens,
])[] = [
  ['foreground', 'background'],
  ['foreground', 'card'],
  ['foreground', 'muted'],
  ['cardForeground', 'card'],
  ['popoverForeground', 'popover'],
  ['primaryForeground', 'primary'],
  ['secondaryForeground', 'secondary'],
  ['mutedForeground', 'background'],
  ['mutedForeground', 'card'],
  ['mutedForeground', 'muted'],
  ['accentForeground', 'accent'],
  ['destructiveForeground', 'destructive'],
  ['destructiveSoftForeground', 'destructiveSoft'],
  ['successForeground', 'success'],
  ['successSoftForeground', 'successSoft'],
  ['warningForeground', 'warning'],
  ['warningSoftForeground', 'warningSoft'],
  ['infoForeground', 'info'],
  ['infoSoftForeground', 'infoSoft'],
  ['neutralSoftForeground', 'neutralSoft'],
  ['brandForeground', 'brand'],
  ['brandAccentForeground', 'brandAccent'],
];

/**
 * A line that alone shows where a control is, or that it has focus, and the surface beside it.
 * Each must reach 3 to 1 (WCAG 2.2 AA, 1.4.11).
 */
export const EDGE_PAIRS: readonly (readonly [
  edge: keyof ColourTokens,
  surface: keyof ColourTokens,
])[] = [
  ['input', 'background'],
  ['input', 'card'],
  ['ring', 'background'],
  ['ring', 'card'],
];
