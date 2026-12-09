import { shadow } from '@rent/tokens';
import { router, Stack } from 'expo-router';
import { act, cleanup, renderRouter, screen, within } from 'expo-router/testing-library';
import { AccessibilityInfo, Animated, StyleSheet, Text } from 'react-native';
import TabsLayout from '../app/(tabs)/_layout';
import {
  BAR_MAX_WIDTH,
  BAR_SIDE_MARGIN,
  PILL_WIDTH,
  pillLeft,
  pillTestId,
  TABS,
  tabTestId,
} from '../src/tabs';
import { colours, radius, space, text } from '../src/theme';
import { readMotionSetting } from '../src/motion';
import { Screen } from '../src/ui';

// M15 plan 4.3 (ADR-019 point 5): the tab bar floats, and one evergreen pill sits behind the
// chosen tab. Its names, order and addresses are tabs.test.tsx's business; its icons and words
// are m14-tabs.test.tsx's. Both run as they were, but for the one assertion the founder approved.

const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const stand = (name: string) =>
  function StandIn() {
    return (
      <Screen title={name} scroll>
        <Text>{`${name} screen`}</Text>
      </Screen>
    );
  };

const ROUTES = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/home': stand('Home'),
  '(tabs)/payments': stand('Payments'),
  '(tabs)/repairs/index': stand('Repairs'),
  '(tabs)/messages/index': stand('Messages'),
  '(tabs)/profile': stand('Profile'),
  thread: function Pushed() {
    return (
      <Screen title="A conversation" scroll>
        <Text>pushed on top</Text>
      </Screen>
    );
  },
};

interface Shown {
  readonly props: Record<string, unknown>;
  readonly parent: Shown | null;
}

const flat = (node: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

/** The bar itself: the nearest thing around a tab that is filled white. */
function barOf(tab: Shown): Record<string, unknown> {
  for (let at: Shown | null = tab; at; at = at.parent)
    if (flat(at).backgroundColor === colours.card) return flat(at);
  throw new Error('no bar around the tab');
}

/** Where the pill can be on this phone: behind each of the five tabs. */
const PLACES = TABS.map((_, index) => pillLeft(index, 390 - 2 * BAR_SIDE_MARGIN));

/** The slides started towards one of the pill's places (the navigator has animations of its own). */
const slides = (timing: jest.SpyInstance) =>
  (timing.mock.calls as [unknown, Animated.TimingAnimationConfig][])
    .map(([, config]) => config)
    .filter((config) => PLACES.includes(config.toValue as number));

const translateX = (node: { props: { style?: unknown } }) =>
  (flat(node).transform as { translateX?: number }[]).find((part) => 'translateX' in part)!
    .translateX;

beforeEach(() => {
  mockWindow.width = 390;
  mockWindow.fontScale = 1;
});

afterEach(async () => {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  await cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
  await readMotionSetting();
});

describe('M15 tab bar: it floats, with one evergreen pill on the chosen tab', () => {
  it('the pill is on the chosen tab and on no other, behind that tab’s icon', async () => {
    await renderRouter(ROUTES, { initialUrl: '/repairs' });
    await screen.findByTestId(tabTestId('Repairs'));
    const pills = TABS.map((tab) => screen.queryByTestId(pillTestId(tab.title)));
    expect(pills.map((pill) => pill !== null)).toEqual([false, false, true, false, false]);

    const pill = screen.getByTestId(pillTestId('Repairs'));
    expect(flat(pill).backgroundColor).toBe(colours.primary);
    expect(flat(pill).width).toBe(PILL_WIDTH);
    // Centred in the third of five equal tabs, across the bar's width on this phone.
    const barWidth = 390 - 2 * BAR_SIDE_MARGIN;
    expect(translateX(pill)).toBe(pillLeft(2, barWidth));
    expect(pillLeft(2, barWidth) + PILL_WIDTH / 2).toBeCloseTo(barWidth / 2);
    // A picture only: the tab says for itself that it is the chosen one.
    expect(screen.getByTestId(tabTestId('Repairs'))).toBeSelected();
    expect(screen.getByTestId(tabTestId('Home'))).not.toBeSelected();
  });

  it('the pill slides to a newly chosen tab', async () => {
    const timing = jest.spyOn(Animated, 'timing');
    await renderRouter(ROUTES, { initialUrl: '/home' });
    expect(await screen.findByTestId(pillTestId('Home'))).toBeTruthy();
    // It is there when the bar first appears: nothing slides in.
    expect(slides(timing)).toEqual([]);

    await act(async () => {
      router.push('/profile');
    });
    expect(await screen.findByTestId(pillTestId('Profile'))).toBeTruthy();
    expect(screen.queryByTestId(pillTestId('Home'))).toBeNull();
    expect(slides(timing).map((config) => config.toValue)).toEqual([PLACES[4]]);
    expect(slides(timing)[0]!.duration).toBeLessThan(400);
  });

  it('with "Reduce motion" on, the pill is simply on the newly chosen tab', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await readMotionSetting();
    const timing = jest.spyOn(Animated, 'timing');
    await renderRouter(ROUTES, { initialUrl: '/home' });
    await screen.findByTestId(pillTestId('Home'));
    await act(async () => {
      router.push('/profile');
    });
    const pill = await screen.findByTestId(pillTestId('Profile'));
    expect(slides(timing)).toEqual([]);
    expect(translateX(pill)).toBe(PLACES[4]);
  });

  it('the chosen tab’s icon is white on the pill; the others are quiet', async () => {
    await renderRouter(ROUTES, { initialUrl: '/payments' });
    for (const tab of TABS) {
      const slot = within(await screen.findByTestId(tabTestId(tab.title))).getByTestId(
        `icon-${tabTestId(tab.title)}`,
      ) as unknown as { children: { props: Record<string, unknown> }[] };
      expect(slot.children[0]!.props.stroke).toBe(
        tab.title === 'Payments' ? colours.primaryForeground : colours.mutedForeground,
      );
    }
  });

  it('the bar is white with the sheet’s corner and the raised shadow, inset and no wider than a phone', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    const bar = barOf((await screen.findByTestId(tabTestId('Home'))) as unknown as Shown);
    expect(bar.borderRadius).toBe(radius.sheet);
    expect(bar.shadowColor).toBe(shadow.raised.native.colour);
    expect(bar.elevation).toBe(shadow.raised.native.elevation);
    expect(bar.maxWidth).toBe(BAR_MAX_WIDTH);
    expect(BAR_SIDE_MARGIN).toBeGreaterThanOrEqual(space(3));
  });

  it('the bar grows with the phone’s text size, to twice, and no further', async () => {
    const heightAt = async (fontScale: number) => {
      mockWindow.fontScale = fontScale;
      await renderRouter(ROUTES, { initialUrl: '/home' });
      const bar = barOf((await screen.findByTestId(tabTestId('Home'))) as unknown as Shown);
      await cleanup();
      return Number(bar.height);
    };
    const [usual, large, largest, beyond] = [
      await heightAt(1),
      await heightAt(1.5),
      await heightAt(2),
      await heightAt(3),
    ];
    expect(large - usual).toBe(text.caption.lineHeight * 0.5);
    expect(largest - usual).toBe(text.caption.lineHeight);
    expect(beyond).toBe(largest);
  });

  it('a place keeps the bar’s height clear at its end, so nothing ends up behind the bar', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    const bar = barOf((await screen.findByTestId(tabTestId('Home'))) as unknown as Shown);
    const page = flat({
      props: { style: screen.getByTestId('screen-scroll').props.contentContainerStyle },
    });
    expect(Number(page.paddingBottom)).toBeGreaterThanOrEqual(Number(bar.height) + space(3));
  });

  it('a screen pushed on top has no tab bar and keeps its own padding', async () => {
    await renderRouter(ROUTES, { initialUrl: '/thread' });
    await screen.findByText('pushed on top');
    expect(screen.queryByTestId(tabTestId('Home'))).toBeNull();
    const page = flat({
      props: { style: screen.getByTestId('screen-scroll').props.contentContainerStyle },
    });
    expect(page.paddingBottom).toBe(space(10));
  });
});
