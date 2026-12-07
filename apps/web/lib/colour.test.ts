import { describe, expect, it } from 'vitest';
import { contrastRatio, inkOnWhite, isHexColour, parseHex, textOn, type Rgb } from './colour';

describe('AD-01 branding colours', () => {
  it('accepts only six-digit hex colours, as the API does', () => {
    expect(isHexColour('#0F766E')).toBe(true);
    expect(isHexColour('#0f766e')).toBe(true);
    expect(isHexColour('#FFF')).toBe(false);
    expect(isHexColour('0F766E')).toBe(false);
    expect(parseHex('#0F766E')).toEqual([15, 118, 110]);
    expect(parseHex('red')).toBeNull();
  });

  it('picks the text colour that reads best on any brand colour', () => {
    expect(textOn('#0F766E')).toBe('#ffffff');
    expect(textOn('#F59E0B')).toBe('#111827');
    expect(textOn('#FFFFFF')).toBe('#111827');
    expect(textOn('#000000')).toBe('#ffffff');
    for (const hex of ['#0F766E', '#F59E0B', '#777777', '#1D4ED8', '#FDE047']) {
      const background = parseHex(hex);
      const text = parseHex(textOn(hex));
      if (!background || !text) throw new Error('unparsable colour');
      // At least WCAG AA for large text, whatever colour the company picks.
      expect(contrastRatio(background, text)).toBeGreaterThanOrEqual(3);
    }
  });

  it('NFR-A reaches 4.5:1, AA for small text, on every brand colour', () => {
    // #CB39D5 is the colour a random AD-01 branding run left behind when the M13 axe specs failed
    // (2026-12-07): white and the ink colour both stay under 4.5:1 on it.
    const colours: [number, number, number][] = [[203, 57, 213]];
    for (let r = 0; r <= 255; r += 5)
      for (let g = 0; g <= 255; g += 5) for (let b = 0; b <= 255; b += 5) colours.push([r, g, b]);
    const failures = colours.filter((rgb) => {
      const hex = `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
      const text = parseHex(textOn(hex));
      return !text || contrastRatio(rgb, text) < 4.5;
    });
    expect(failures).toEqual([]);
  });
});

describe('M13 4.4 NFR-A the menu’s mark for the current page, in any brand colour', () => {
  const WHITE: Rgb = [255, 255, 255];
  const LABEL: Rgb = [17, 17, 17];
  /** Tailwind's `bg-brand-ink/10` on the white sidebar: a tenth of the colour over white. */
  const tint = (rgb: Rgb): Rgb => [
    rgb[0] * 0.1 + 255 * 0.9,
    rgb[1] * 0.1 + 255 * 0.9,
    rgb[2] * 0.1 + 255 * 0.9,
  ];

  it('keeps a colour that already reads on white, and only darkens a light one', () => {
    expect(inkOnWhite('#0F766E')).toBe('#0f766e');
    expect(inkOnWhite('#1D4ED8')).toBe('#1d4ed8');
    const amber = parseHex('#F59E0B');
    const ink = parseHex(inkOnWhite('#F59E0B'));
    if (!amber || !ink) throw new Error('unparsable colour');
    expect(ink).not.toEqual(amber);
    expect(ink.every((channel, i) => channel <= amber[i]!)).toBe(true);
  });

  it('reaches 4.5:1 on white and 3:1 on its own tint, with the label 4.5:1 on the tint', () => {
    const failures: string[] = [];
    for (let r = 0; r <= 255; r += 17)
      for (let g = 0; g <= 255; g += 17)
        for (let b = 0; b <= 255; b += 17) {
          const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
          const ink = parseHex(inkOnWhite(hex));
          if (
            !ink ||
            contrastRatio(ink, WHITE) < 4.5 ||
            contrastRatio(ink, tint(ink)) < 3 ||
            contrastRatio(LABEL, tint(ink)) < 4.5
          )
            failures.push(hex);
        }
    expect(failures).toEqual([]);
  });
});
