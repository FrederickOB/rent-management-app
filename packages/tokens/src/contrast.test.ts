import { describe, expect, it } from 'vitest';
import { colours, EDGE_PAIRS, TEXT_PAIRS, type ColourTokens, type Mode } from './colours';
import { AA_EDGE, AA_TEXT, contrast, luminance, parseHex } from './contrast';

const MODES: readonly Mode[] = ['light', 'dark'];

describe('NFR-A tokens: the contrast calculation is WCAG 2.2’s', () => {
  it('gives 21 for black on white and 1 for a colour on itself, whichever comes first', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
    expect(contrast('#0F766E', '#0f766e')).toBe(1);
  });

  it('matches published ratios', () => {
    // #767676 is the lightest grey that passes AA on white; #777777 just fails.
    expect(contrast('#767676', '#FFFFFF')).toBeGreaterThanOrEqual(AA_TEXT);
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(AA_TEXT);
  });

  it('reads a hex colour with or without its #, and nothing else', () => {
    expect(parseHex('#0F766E')).toEqual([15, 118, 110]);
    expect(parseHex('0f766e')).toEqual([15, 118, 110]);
    expect(parseHex('#fff')).toBeNull();
    expect(parseHex('teal')).toBeNull();
    expect(() => contrast('#FFFFFF', 'teal')).toThrow(/teal/);
    expect(luminance([0, 0, 0])).toBe(0);
    expect(luminance([255, 255, 255])).toBeCloseTo(1, 10);
  });
});

describe('NFR-A tokens: every text and fill pair meets WCAG 2.2 AA', () => {
  for (const mode of MODES) {
    it.each(TEXT_PAIRS.map(([text, fill]) => ({ text, fill })))(
      `${mode}: $text on $fill is at least 4.5 to 1`,
      ({ text, fill }) => {
        expect(contrast(colours[mode][text], colours[mode][fill])).toBeGreaterThanOrEqual(AA_TEXT);
      },
    );
  }

  it('checks every foreground token against the fill it is named for', () => {
    const tokens = Object.keys(colours.light) as (keyof ColourTokens)[];
    const texts = tokens.filter((token) => token.endsWith('Foreground') || token === 'foreground');
    const checked = new Set(TEXT_PAIRS.map(([text]) => text));
    expect(texts.filter((token) => !checked.has(token))).toEqual([]);
  });
});

describe('NFR-A tokens: a field’s edge and the focus ring meet 3 to 1', () => {
  for (const mode of MODES) {
    it.each(EDGE_PAIRS.map(([edge, surface]) => ({ edge, surface })))(
      `${mode}: $edge against $surface is at least 3 to 1`,
      ({ edge, surface }) => {
        expect(contrast(colours[mode][edge], colours[mode][surface])).toBeGreaterThanOrEqual(
          AA_EDGE,
        );
      },
    );
  }
});

describe('NFR-A tokens: status is never told by colour alone', () => {
  // The soft fills carry a label everywhere they are used. They must also differ in lightness from
  // the surface they sit on, so a badge is visible as a shape without colour vision.
  const softs = ['destructiveSoft', 'successSoft', 'warningSoft', 'infoSoft'] as const;
  for (const mode of MODES) {
    it.each(softs)(`${mode}: %s differs in lightness from the card behind it`, (soft) => {
      const fill = parseHex(colours[mode][soft]);
      const card = parseHex(colours[mode].card);
      expect(fill && card && luminance(fill) !== luminance(card)).toBe(true);
    });
  }
});

describe('NFR-A tokens: arrears by age reads without colour vision (ADR-018)', () => {
  const steps = ['ageing1', 'ageing2', 'ageing3', 'ageing4'] as const;
  for (const mode of MODES) {
    it(`${mode}: each step is darker than the one before it`, () => {
      const lights = steps.map((step) => luminance(parseHex(colours[mode][step])!));
      for (let i = 1; i < lights.length; i += 1) expect(lights[i]).toBeLessThan(lights[i - 1]!);
    });
  }
});
