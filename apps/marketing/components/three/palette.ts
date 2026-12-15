import { colours } from '@rent/tokens';

/**
 * The clay palette of the 3D illustrations (M17 decision 4): the product's own colours from
 * packages/tokens, plus the warm sand and concrete of Accra buildings. Every scene draws from
 * this list and nothing else, so the illustrations read as one family.
 */
const light = colours.light;

export const clay = {
  evergreen: light.primary,
  deep: light.hero,
  glow: light.heroGlow,
  mint: '#9ED8C6',
  mintSoft: light.primarySoft,
  gold: light.highlight,
  goldEdge: light.highlightEdge,
  sand: '#EBDFC9',
  sandShade: '#D8C7A6',
  sandDark: '#BFA77F',
  concrete: '#E2E7DF',
  concreteShade: '#C9D1C6',
  road: '#5B6B66',
  ink: light.foreground,
  glass: '#1F4E45',
  white: '#FFFFFF',
  paper: '#FBFAF6',
  tank: '#26332F',
  leaf: '#2F8A5B',
  trunk: '#9A7A55',
  rose: '#E7A08B',
  sky: '#9CC3E6',
} as const;

export type ClayColour = keyof typeof clay;
