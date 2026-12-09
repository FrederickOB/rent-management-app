import { Platform } from 'react-native';

import type * as Theme from '../src/theme';

// The M14 phone run (docs/plans/M14.md, section 11): what only a phone showed.

type Phone = 'ios' | 'android' | 'web';

/** The theme as a build for that platform loads it. */
function themeOn<T>(os: Phone, read: (theme: typeof Theme) => T): T {
  let found: T | undefined;
  jest.isolateModules(() => {
    const replaced = jest.replaceProperty(Platform, 'OS', os);
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded again, per platform
      found = read(require('../src/theme') as typeof Theme);
    } finally {
      replaced.restore();
    }
  });
  return found as T;
}

describe('M14 decision 6 a unit code that leads a card has emphasis on each phone', () => {
  it('asks Android for bold, since its monospace draws semibold as regular', () => {
    expect(themeOn('android', (theme) => theme.monoFamily)).toBe('monospace');
    expect(themeOn('android', (theme) => theme.monoEmphasis)).toBe('700');
  });

  it('keeps semibold on Apple and on the web, where the font has it', () => {
    expect(themeOn('ios', (theme) => theme.monoEmphasis)).toBe('600');
    expect(themeOn('web', (theme) => theme.monoEmphasis)).toBe('600');
  });

  it('leaves every other weight in the theme at regular or semibold', () => {
    expect(themeOn('android', (theme) => theme.fontWeight)).toEqual({
      regular: '400',
      semibold: '600',
    });
  });
});
