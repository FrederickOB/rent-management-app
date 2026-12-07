export type Rgb = readonly [number, number, number];

const DARK_TEXT = '#111827';
const LIGHT_TEXT = '#ffffff';
const BLACK_TEXT = '#000000';
const DARK_RGB: Rgb = [17, 24, 39];

export const isHexColour = (value: string): boolean => /^#[0-9a-fA-F]{6}$/.test(value);

export function parseHex(hex: string): Rgb | null {
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const [, digits = ''] = match;
  const value = Number.parseInt(digits, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function linear(channel: number): number {
  const s = channel / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance. */
export function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** WCAG 2.2 AA for normal-size text: the shell's sender name on the brand colour is small. */
const MIN_CONTRAST = 4.5;

/**
 * Text colour that reads best on a company's brand colour, so any colour a company picks stays
 * legible at 4.5:1. White or the ink colour, as before; but on a mid-tone colour (#CB39D5, #777777:
 * about 7% of all colours) neither reaches 4.5:1, and then pure black does. White or black always
 * reaches at least 4.58:1 on any colour.
 */
export function textOn(hex: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return LIGHT_TEXT;
  const light = contrastRatio(rgb, [255, 255, 255]);
  const dark = contrastRatio(rgb, DARK_RGB);
  if (Math.max(light, dark) < MIN_CONTRAST) return BLACK_TEXT;
  return light >= dark ? LIGHT_TEXT : DARK_TEXT;
}
