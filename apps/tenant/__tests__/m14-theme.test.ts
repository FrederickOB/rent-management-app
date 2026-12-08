import { colours as tokenColours, font, radius as tokenRadius, shadow, type } from '@rent/tokens';
import { Platform } from 'react-native';
import { figureStep } from '../src/fit';
import { ICON_NAMES, paymentMethodIcon } from '../src/icons';
import { TABS } from '../src/tabs';
import type * as Theme from '../src/theme';
import { depth, hero, highlight, monoFamily, pressed, radius, soft, text } from '../src/theme';

// M14 plan 4.1 and 4.5 (ADR-018): the new tokens reach the tenant theme as they reach the web
// stylesheet and the no-login pages. theme.test.ts holds the rest of the theme to the package.

/** The theme as the web build loads it. */
function onWeb<T>(read: (theme: typeof Theme) => T): T {
  let found: T | undefined;
  jest.isolateModules(() => {
    const replaced = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded again, as on the web
      found = read(require('../src/theme') as typeof Theme);
    } finally {
      replaced.restore();
    }
  });
  return found as T;
}

describe('M14 tokens parity: depth, the hero and gold reach the tenant theme (ADR-018)', () => {
  it.each(['sheet', 'raised'] as const)(
    'the %s shadow is the tokens’ own, in a phone’s terms and in CSS on the web',
    (step) => {
      const native = shadow[step].native;
      expect(depth[step]).toEqual({
        shadowColor: native.colour,
        shadowOpacity: native.opacity,
        shadowRadius: native.radius,
        shadowOffset: { width: 0, height: native.offsetY },
        elevation: native.elevation,
      });
      expect(onWeb((theme) => theme.depth[step])).toEqual({ boxShadow: shadow[step].css });
    },
  );

  it('a hero, its gold action and the mint tile take the tokens’ colours', () => {
    const light = tokenColours.light;
    expect(hero).toEqual({
      fill: light.hero,
      ink: light.heroForeground,
      quiet: light.heroMutedForeground,
      line: light.heroTrack,
    });
    expect(highlight).toEqual({ fill: light.highlight, ink: light.highlightForeground });
    expect(soft).toEqual({ fill: light.primarySoft, ink: light.primarySoftForeground });
    // Pressed gold is a token too, and is not the gold it replaces.
    expect(Object.values(light)).toContain(pressed.highlight);
    expect(pressed.highlight).not.toBe(highlight.fill);
  });

  it('the hero’s corner and its two figure sizes are the tokens’', () => {
    expect(radius.sheet).toBe(tokenRadius.sheet);
    expect(text.hero).toEqual({ fontSize: type.hero.size, lineHeight: type.hero.lineHeight });
    expect(text.figure).toEqual({ fontSize: type.figure.size, lineHeight: type.figure.lineHeight });
  });

  it('codes use the phone’s own monospace, and on the web the no-login pages’ stack', () => {
    expect(Platform.OS).toBe('ios');
    expect(monoFamily).toBe('Menlo');
    expect(onWeb((theme) => theme.monoFamily)).toBe(font.mono);
  });
});

describe('M14 4.5 a hero’s figure is as large as stays on one line', () => {
  it('48 points on most phones, 36 on a 5-inch screen', () => {
    // What a hero leaves the figure: the screen, less 16 points each side and the hero’s own 20.
    expect(figureStep('GH₵2,200.00', 393 - 72)).toBe('hero');
    expect(figureStep('GH₵2,200.00', 360 - 72)).toBe('figure');
  });

  it('a longer amount drops a size, down to 24 points at worst', () => {
    expect(figureStep('GH₵27,003.00', 393 - 72)).toBe('figure');
    expect(figureStep('GH₵1,250,000.00', 360 - 72)).toBe('title');
    expect(figureStep('GH₵999,999,999,999.00', 200)).toBe('title');
  });
});

describe('M14 decision 7 the app’s icons are a dozen drawings in one file', () => {
  it('each tab has a drawing of its own', () => {
    const icons = TABS.map((tab) => tab.icon);
    expect(new Set(icons).size).toBe(TABS.length);
    for (const icon of icons) expect(ICON_NAMES).toContain(icon);
  });

  it('each way of paying has its drawing; one the app does not know gets the receipt', () => {
    expect(paymentMethodIcon('momo')).toBe('phone');
    expect(paymentMethodIcon('card')).toBe('card');
    expect(paymentMethodIcon('cash')).toBe('cash');
    expect(paymentMethodIcon('cheque')).toBe('cheque');
    expect(paymentMethodIcon('bank_transfer')).toBe('bank');
    expect(paymentMethodIcon('test')).toBe('receipt');
    expect(paymentMethodIcon('toString')).toBe('receipt');
  });

  it('finds the same drawing from the words the API sends for each way of paying', () => {
    expect(paymentMethodIcon('Mobile money')).toBe('phone');
    expect(paymentMethodIcon('Card')).toBe('card');
    expect(paymentMethodIcon('Cash')).toBe('cash');
    expect(paymentMethodIcon('Cheque')).toBe('cheque');
    expect(paymentMethodIcon('Bank transfer')).toBe('bank');
    expect(paymentMethodIcon('Payment')).toBe('receipt');
  });

  it('stays a small set: no icon font, no image', () => {
    expect(ICON_NAMES.length).toBeLessThanOrEqual(12);
  });
});
