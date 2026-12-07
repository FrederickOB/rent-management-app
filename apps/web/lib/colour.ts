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

const WHITE_RGB: Rgb = [255, 255, 255];

const toHex = (rgb: Rgb): string =>
  `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

/**
 * A company's brand colour as a mark on white (M13 plan 4.4): the menu's bar and icon for the
 * current page. The colour itself when it reaches 4.5:1 on white; a lighter one (the platform's
 * amber, a yellow) is darkened just enough, keeping its hue. At 4.5:1 on white it also keeps 3:1
 * against the pale tint of itself the menu puts behind the current page (WCAG 2.2, 1.4.11).
 */
export function inkOnWhite(hex: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return DARK_TEXT;
  // Whole percentages and integer channels: a step darker at a time, from the colour itself.
  for (let keep = 100; keep >= 0; keep -= 1) {
    const darker: Rgb = [
      Math.floor((rgb[0] * keep) / 100),
      Math.floor((rgb[1] * keep) / 100),
      Math.floor((rgb[2] * keep) / 100),
    ];
    if (contrastRatio(darker, WHITE_RGB) >= MIN_CONTRAST) return toHex(darker);
  }
  return BLACK_TEXT;
}
