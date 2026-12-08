import { describe, expect, it } from 'vitest';
import { colours } from './colours';
import {
  BRAND_TOKENS,
  cssColourVariables,
  cssDeclarations,
  cssName,
  cssRadiusVariables,
  cssShadowVariables,
} from './css';
import { MIN_TOUCH_TARGET, radius, shadow, space, SPACE_UNIT, type, weight } from './scale';

describe('M13 tokens: one set of colours in two modes', () => {
  it('names the same tokens in light and dark, in the same order', () => {
    expect(Object.keys(colours.dark)).toEqual(Object.keys(colours.light));
  });

  it('holds only six-digit hex colours, in capitals', () => {
    for (const mode of ['light', 'dark'] as const)
      for (const [token, value] of Object.entries(colours[mode]))
        expect(value, `${mode}.${token}`).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('keeps the platform’s brand defaults the same in both modes: a company sets them', () => {
    for (const token of BRAND_TOKENS) expect(colours.dark[token]).toBe(colours.light[token]);
  });
});

describe('M13 tokens: CSS custom properties, named as shadcn reads them', () => {
  it('turns a token’s name into its property', () => {
    expect(cssName('background')).toBe('--background');
    expect(cssName('mutedForeground')).toBe('--muted-foreground');
    expect(cssName('destructiveSoftForeground')).toBe('--destructive-soft-foreground');
  });

  it('lists every colour once per mode, with its value', () => {
    for (const mode of ['light', 'dark'] as const) {
      const variables = cssColourVariables(mode);
      expect(variables).toHaveLength(Object.keys(colours[mode]).length);
      expect(new Set(variables.map(([name]) => name)).size).toBe(variables.length);
      expect(variables).toContainEqual(['--background', colours[mode].background]);
      expect(variables).toContainEqual(['--muted-foreground', colours[mode].mutedForeground]);
    }
  });

  it('includes what shadcn’s components need', () => {
    const names = new Set(cssColourVariables('light').map(([name]) => name));
    for (const needed of [
      '--background',
      '--foreground',
      '--card',
      '--card-foreground',
      '--popover',
      '--popover-foreground',
      '--primary',
      '--primary-foreground',
      '--secondary',
      '--secondary-foreground',
      '--muted',
      '--muted-foreground',
      '--accent',
      '--accent-foreground',
      '--destructive',
      '--border',
      '--input',
      '--ring',
    ])
      expect(names.has(needed), needed).toBe(true);
  });

  it('writes declarations one per line', () => {
    expect(cssDeclarations(cssRadiusVariables())).toBe(
      '  --radius-control: 10px;\n  --radius-card: 16px;\n  --radius-sheet: 20px;\n  --radius-pill: 999px;',
    );
    expect(cssDeclarations([['--background', '#FAFAFA']], '')).toBe('--background: #FAFAFA;');
  });
});

describe('M13 tokens: type, space, corners and targets', () => {
  it('has eight type sizes, each with a line height on the 4-pixel grid', () => {
    const steps = Object.values(type);
    expect(steps.map((step) => step.size)).toEqual([12, 14, 16, 20, 24, 30, 36, 48]);
    for (const step of steps) {
      expect(step.lineHeight).toBeGreaterThan(step.size);
      expect(step.lineHeight % 2).toBe(0);
    }
    expect(weight).toEqual({ regular: 400, semibold: 600 });
  });

  it('keeps spacing on the 4-pixel grid and refuses anything off it', () => {
    expect(SPACE_UNIT).toBe(4);
    expect(space(0)).toBe(0);
    expect(space(4)).toBe(16);
    expect(() => space(1.5)).toThrow(/whole number/);
    expect(() => space(-1)).toThrow(/whole number/);
  });

  it('NFR-DEV: a touch target is at least 44 pixels', () => {
    expect(MIN_TOUCH_TARGET).toBeGreaterThanOrEqual(44);
    expect(radius).toEqual({ control: 10, card: 16, sheet: 20, pill: 999 });
  });
});

describe('M14 tokens: depth in three places (ADR-018)', () => {
  it('has two shadows, each with a CSS value and React Native’s', () => {
    expect(Object.keys(shadow)).toEqual(['sheet', 'raised']);
    for (const step of Object.values(shadow)) {
      expect(step.css).toMatch(/^0 \d+px \d+px rgb\(/);
      expect(step.native.colour).toMatch(/^#[0-9A-F]{6}$/);
      expect(step.native.opacity).toBeGreaterThan(0);
      expect(step.native.opacity).toBeLessThanOrEqual(0.12);
    }
  });

  it('writes them as custom properties', () => {
    expect(cssShadowVariables()).toEqual([
      ['--shadow-sheet', shadow.sheet.css],
      ['--shadow-raised', shadow.raised.css],
    ]);
  });
});
