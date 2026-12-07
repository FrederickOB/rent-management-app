import {
  AA_TEXT,
  colours as tokenColours,
  contrast,
  font,
  MIN_TOUCH_TARGET,
  radius as tokenRadius,
  space as tokenSpace,
  SPACE_UNIT,
  type as tokenType,
  weight,
} from '@rent/tokens';
import { Platform } from 'react-native';
import {
  APP_TEXT_PAIRS,
  colours,
  fontFamily,
  fontWeight,
  MIN_TOUCH_TARGET as themeTarget,
  offline,
  pressed,
  radius,
  space,
  text,
  tones,
} from '../src/theme';

const fs = jest.requireActual('fs') as {
  readFileSync(path: string, encoding: 'utf8'): string;
  readdirSync(
    path: string,
    options: { withFileTypes: true },
  ): {
    name: string;
    isDirectory(): boolean;
  }[];
};
const root = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();

/** Every TypeScript source of the app's screens and modules, relative to the app. */
function sources(dir: string): string[] {
  return fs
    .readdirSync(`${root}/${dir}`, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? sources(`${dir}/${entry.name}`)
        : /\.tsx?$/.test(entry.name)
          ? [`${dir}/${entry.name}`]
          : [],
    );
}

/** A source without its comments, so a colour named in a comment is not counted. */
const code = (file: string): string =>
  fs
    .readFileSync(`${root}/${file}`, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('M13 tokens parity: the tenant theme holds packages/tokens’ values (ADR-017)', () => {
  it('its colours are the tokens’ light colours, every one (dark mode waits, decision 8)', () => {
    expect(colours).toEqual(tokenColours.light);
    expect(Object.keys(colours).sort()).toEqual(Object.keys(tokenColours.light).sort());
  });

  it('its type scale is the tokens’ six sizes with their line heights', () => {
    expect(Object.keys(text).sort()).toEqual(Object.keys(tokenType).sort());
    for (const [step, { size, lineHeight }] of Object.entries(tokenType))
      expect(text[step as keyof typeof text]).toEqual({ fontSize: size, lineHeight });
  });

  it('its two weights are the tokens’ regular and semibold', () => {
    expect(Number(fontWeight.regular)).toBe(weight.regular);
    expect(Number(fontWeight.semibold)).toBe(weight.semibold);
    expect(Object.keys(fontWeight).sort()).toEqual(Object.keys(weight).sort());
  });

  it('its corners, spacing and least touch target are the tokens’', () => {
    expect(radius).toEqual(tokenRadius);
    expect(space(1)).toBe(SPACE_UNIT);
    expect(space(4)).toBe(tokenSpace(4));
    expect(themeTarget).toBe(MIN_TOUCH_TARGET);
  });

  it('uses the phone’s own font, and on the web the system stack the no-login pages use', () => {
    expect(Platform.OS).not.toBe('web');
    expect(fontFamily).toBeUndefined();
    jest.isolateModules(() => {
      const replaced = jest.replaceProperty(Platform, 'OS', 'web');
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded again, as on the web
        const onWeb = require('../src/theme') as { fontFamily: string | undefined };
        expect(onWeb.fontFamily).toBe(font.system);
      } finally {
        replaced.restore();
      }
    });
  });

  it('maps each status tone to the tokens’ soft fill and its text', () => {
    expect(tones.ok).toEqual({ fill: colours.successSoft, ink: colours.successSoftForeground });
    expect(tones.waiting).toEqual({
      fill: colours.warningSoft,
      ink: colours.warningSoftForeground,
    });
    expect(tones.past).toEqual({ fill: colours.neutralSoft, ink: colours.neutralSoftForeground });
    expect(offline).toEqual({
      fill: colours.infoSoft,
      ink: colours.infoSoftForeground,
      edge: colours.info,
    });
  });

  it('no screen or module outside the theme writes a colour of its own', () => {
    const hex = /['"`]#[0-9A-Fa-f]{3,8}['"`]|rgba?\(/;
    const own = [...sources('app'), ...sources('src')].filter(
      (file) => file !== 'src/theme.ts' && hex.test(code(file)),
    );
    expect(own).toEqual([]);
  });
});

describe('NFR-A the tenant theme’s text stays readable', () => {
  it.each(APP_TEXT_PAIRS.map(([fore, back, where]) => [where, fore, back]))(
    '%s (%s on %s) reaches 4.5 to 1',
    (_where, fore, back) => {
      expect(contrast(fore, back)).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it.each(Object.entries(tones))('the %s badge’s text on its fill reaches 4.5 to 1', (_, tone) => {
    expect(contrast(tone.ink, tone.fill)).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('a pressed control changes its fill, never its words’ opacity', () => {
    expect(Object.values(pressed).every((fill) => /^#[0-9A-F]{6}$/.test(fill))).toBe(true);
    const fading = [...sources('app'), ...sources('src')].filter((file) =>
      /\bopacity\s*:/.test(code(file)),
    );
    expect(fading).toEqual([]);
  });
});
