/** WCAG 2.2 contrast between two colours, for checking tokens and a company's brand colour. */

export type Rgb = readonly [red: number, green: number, blue: number];

/** The least contrast for body text (1.4.3) and for a control's edge or focus ring (1.4.11). */
export const AA_TEXT = 4.5;
export const AA_EDGE = 3;

/** `#RRGGBB`, with or without the `#`. Null for anything else. */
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

/** WCAG relative luminance: 0 for black, 1 for white. */
export function luminance([red, green, blue]: Rgb): number {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** The contrast ratio of two hex colours, from 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const first = parseHex(a);
  const second = parseHex(b);
  if (!first || !second) throw new Error(`Not a six-digit hex colour: ${first ? b : a}`);
  const lighter = Math.max(luminance(first), luminance(second));
  const darker = Math.min(luminance(first), luminance(second));
  return (lighter + 0.05) / (darker + 0.05);
}
