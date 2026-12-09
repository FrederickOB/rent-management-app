/**
 * The colour tokens (ADR-017, amended by ADR-018 and ADR-019; M13 plan 4.2, M14 plan 4.1, M15 plan 4.1). One set of names for the web app, the no-login pages
 * and the tenant app, in a light and a dark mode. The names follow shadcn's convention, so its
 * components read them unchanged; the status colours and the brand pair are this product's own.
 *
 * Every value is a six-digit hex colour. `src/contrast.test.ts` holds each text and fill pair to
 * WCAG 2.2 AA, so a change that makes text hard to read fails there.
 */
export interface ColourTokens {
  /** The page behind everything: a tint the content sheet sits on (ADR-018). */
  readonly background: string;
  /** Body text on the page. */
  readonly foreground: string;
  /** A raised surface: cards, tables, panels. */
  readonly card: string;
  readonly cardForeground: string;
  /** A floating surface: menus, popovers, dialogs. */
  readonly popover: string;
  readonly popoverForeground: string;
  /** The main action on a screen. Evergreen, the same in every company (ADR-018). */
  readonly primary: string;
  readonly primaryForeground: string;
  /** A tint of the main colour: the chosen tab, a quiet tile behind an icon. */
  readonly primarySoft: string;
  readonly primarySoftForeground: string;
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

  /** The lead surface of a screen: collected this month, rent due (ADR-018). */
  readonly hero: string;
  readonly heroForeground: string;
  /** Labels and quieter lines on a hero. */
  readonly heroMutedForeground: string;
  /** The empty part of a bar drawn on a hero. Never behind text. */
  readonly heroTrack: string;
  /**
   * The lighter end of a hero's gradient (ADR-019). The gradient runs from here to `hero`, so the
   * hero's text colours are tested on this, its lightest point. Gold text is not: keep it off.
   */
  readonly heroGlow: string;
  /** The one action on a hero, and a hero's progress. */
  readonly highlight: string;
  readonly highlightForeground: string;
  /** The solid lower edge of the one action on a hero, which it sinks onto when pressed (ADR-019). A fill; no text sits on it. */
  readonly highlightEdge: string;

  /**
   * Arrears by age, youngest to oldest. Fills only; each step is darker than the last, so the bar
   * reads without colour vision, and its figures are always written beside it.
   */
  readonly ageing1: string;
  readonly ageing2: string;
  readonly ageing3: string;
  readonly ageing4: string;

  /** Four tints behind a person's initials. Decoration: the name is always written beside them. */
  readonly avatarMint: string;
  readonly avatarMintForeground: string;
  readonly avatarSand: string;
  readonly avatarSandForeground: string;
  readonly avatarSky: string;
  readonly avatarSkyForeground: string;
  readonly avatarRose: string;
  readonly avatarRoseForeground: string;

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
    background: '#EEF1EC',
    foreground: '#0E1B18',
    card: '#FFFFFF',
    cardForeground: '#0E1B18',
    popover: '#FFFFFF',
    popoverForeground: '#0E1B18',
    primary: '#0F6B5C',
    primaryForeground: '#FFFFFF',
    primarySoft: '#DDF0EA',
    primarySoftForeground: '#0B4A3F',
    secondary: '#F6F8F5',
    secondaryForeground: '#0E1B18',
    muted: '#F6F8F5',
    mutedForeground: '#4A5A55',
    accent: '#F0F4F1',
    accentForeground: '#0E1B18',
    border: '#E4E9E3',
    input: '#788680',
    ring: '#0369A1',

    destructive: '#B91C1C',
    destructiveForeground: '#FFFFFF',
    destructiveSoft: '#FEE2E2',
    destructiveSoftForeground: '#7F1D1D',

    success: '#15803D',
    successForeground: '#FFFFFF',
    successSoft: '#DDF0EA',
    successSoftForeground: '#0B4A3F',

    warning: '#B45309',
    warningForeground: '#FFFFFF',
    warningSoft: '#FDF1D3',
    warningSoftForeground: '#7A4A06',

    info: '#0369A1',
    infoForeground: '#FFFFFF',
    infoSoft: '#E0F2FE',
    infoSoftForeground: '#0C4A6E',

    neutralSoft: '#F0F3EF',
    neutralSoftForeground: '#3A4743',

    hero: '#0B3B33',
    heroForeground: '#FFFFFF',
    heroMutedForeground: '#A9D9CC',
    heroTrack: '#16574B',
    heroGlow: '#14594C',
    highlight: '#F2B441',
    highlightForeground: '#2A1A00',
    highlightEdge: '#C98A1B',

    ageing1: '#F6D9A8',
    ageing2: '#EFA63A',
    ageing3: '#C8501A',
    ageing4: '#7C1D12',

    avatarMint: '#DDF0EA',
    avatarMintForeground: '#0B4A3F',
    avatarSand: '#F6E9CF',
    avatarSandForeground: '#6B4A0A',
    avatarSky: '#E3EEF9',
    avatarSkyForeground: '#1D4E89',
    avatarRose: '#FBE6E0',
    avatarRoseForeground: '#8A2A12',

    brand: '#0F766E',
    brandForeground: '#FFFFFF',
    brandAccent: '#F59E0B',
    brandAccentForeground: '#111827',
  },
  dark: {
    background: '#0A1210',
    foreground: '#ECF2EF',
    card: '#121C19',
    cardForeground: '#ECF2EF',
    popover: '#121C19',
    popoverForeground: '#ECF2EF',
    primary: '#7FD1BC',
    primaryForeground: '#06231D',
    primarySoft: '#123A32',
    primarySoftForeground: '#A9D9CC',
    secondary: '#1B2925',
    secondaryForeground: '#ECF2EF',
    muted: '#16221F',
    mutedForeground: '#9DB0AA',
    accent: '#1B2925',
    accentForeground: '#ECF2EF',
    border: '#25332F',
    input: '#6C827B',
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

    neutralSoft: '#1B2925',
    neutralSoftForeground: '#D0DAD6',

    hero: '#0F4A40',
    heroForeground: '#FFFFFF',
    heroMutedForeground: '#A9D9CC',
    heroTrack: '#1B6355',
    heroGlow: '#14594C',
    highlight: '#F2B441',
    highlightForeground: '#2A1A00',
    highlightEdge: '#C98A1B',

    ageing1: '#F6D9A8',
    ageing2: '#EFA63A',
    ageing3: '#C8501A',
    ageing4: '#7C1D12',

    avatarMint: '#123A32',
    avatarMintForeground: '#A9D9CC',
    avatarSand: '#3D2E0C',
    avatarSandForeground: '#F2D48F',
    avatarSky: '#132B45',
    avatarSkyForeground: '#A9CBEF',
    avatarRose: '#45190F',
    avatarRoseForeground: '#F3B5A4',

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
  // Links and quiet buttons are written in the main colour on the page, a card and a quiet fill.
  ['primary', 'background'],
  ['primary', 'card'],
  ['primary', 'muted'],
  ['primarySoftForeground', 'primarySoft'],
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
  ['heroForeground', 'hero'],
  ['heroMutedForeground', 'hero'],
  ['heroForeground', 'heroTrack'],
  // A hero's gradient, at its lightest (ADR-019).
  ['heroForeground', 'heroGlow'],
  ['heroMutedForeground', 'heroGlow'],
  ['highlightForeground', 'highlight'],
  // The gold figure and progress label on a hero.
  ['highlight', 'hero'],
  ['avatarMintForeground', 'avatarMint'],
  ['avatarSandForeground', 'avatarSand'],
  ['avatarSkyForeground', 'avatarSky'],
  ['avatarRoseForeground', 'avatarRose'],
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
