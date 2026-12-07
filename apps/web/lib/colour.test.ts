import { describe, expect, it } from 'vitest';
import { contrastRatio, isHexColour, parseHex, textOn } from './colour';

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
