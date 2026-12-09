import { shadow } from '@rent/tokens';
import { router, Stack } from 'expo-router';
import { act, cleanup, renderRouter, screen, within } from 'expo-router/testing-library';
import { AccessibilityInfo, Animated, StyleSheet, Text } from 'react-native';
import TabsLayout from '../app/(tabs)/_layout';
import {
  BAR_MAX_WIDTH,
  DISC_RING,
  PILL_WIDTH,
  pillLeft,
  pillTestId,
  TAB_LIFT,
  TABS,
  tabTestId,
} from '../src/tabs';
import { hero, highlight, radius, space, text } from '../src/theme';
import { readMotionSetting } from '../src/motion';
import { Screen } from '../src/ui';

// M15 plan 4.3, option B (ADR-019 points 5 and 7): the tab bar is an evergreen dock, and the
// chosen tab stands on one gold disc that slides to it. Its names, order and addresses are
// tabs.test.tsx's business; its icons and words are m14-tabs.test.tsx's. Both run as they were,
// but for the two assertions the founder approved. These tests were written for option A (a white
// floating bar, an evergreen pill) and follow the founder's change to option B of 2026-12-09.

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

/** The dock itself: the nearest thing around a tab that is filled evergreen. */
function barOf(tab: Shown): Record<string, unknown> {
  for (let at: Shown | null = tab; at; at = at.parent)
    if (flat(at).backgroundColor === hero.fill) return flat(at);
  throw new Error('no bar around the tab');
}

/** Where the disc can be on this phone: under each of the five tabs. */
const PLACES = TABS.map((_, index) => pillLeft(index, 390));

/** The slides started towards one of the pill's places (the navigator has animations of its own). */
const slides = (timing: jest.SpyInstance) =>
  (timing.mock.calls as [unknown, Animated.TimingAnimationConfig][])
    .map(([, config]) => config)
    .filter((config) => PLACES.includes(config.toValue as number));

const translateX = (node: { props: { style?: unknown } }) =>
  (flat(node).transform as { translateX?: number }[]).find((part) => 'translateX' in part)!
    .translateX;

const translateY = (node: { props: { style?: unknown } }) =>
  (flat(node).transform as { translateY?: number }[]).find((part) => 'translateY' in part)!
    .translateY;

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

describe('M15 tab bar: an evergreen dock, with the chosen tab on one gold disc', () => {
  it('the disc is on the chosen tab and on no other, under that tab’s icon', async () => {
    await renderRouter(ROUTES, { initialUrl: '/repairs' });
    await screen.findByTestId(tabTestId('Repairs'));
    const pills = TABS.map((tab) => screen.queryByTestId(pillTestId(tab.title)));
    expect(pills.map((pill) => pill !== null)).toEqual([false, false, true, false, false]);

    const pill = screen.getByTestId(pillTestId('Repairs'));
    expect(flat(pill).backgroundColor).toBe(highlight.fill);
    // Gold, with a ring of the dock's own evergreen round it.
    expect(flat(pill).borderColor).toBe(hero.fill);
    expect(flat(pill).borderWidth).toBe(DISC_RING);
    expect(flat(pill).width).toBe(PILL_WIDTH + 2 * DISC_RING);
    expect(flat(pill).left).toBe(-DISC_RING);
    // Centred in the third of five equal tabs, across the dock's width on this phone.
    const barWidth = 390;
    expect(translateX(pill)).toBe(pillLeft(2, barWidth));
    expect(pillLeft(2, barWidth) + PILL_WIDTH / 2).toBeCloseTo(barWidth / 2);
    // A picture only: the tab says for itself that it is the chosen one.
    expect(screen.getByTestId(tabTestId('Repairs'))).toBeSelected();
    expect(screen.getByTestId(tabTestId('Home'))).not.toBeSelected();
  });

  it('the disc slides to a newly chosen tab', async () => {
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

  it('with "Reduce motion" on, the disc is simply on the newly chosen tab', async () => {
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

  it('the chosen tab’s icon is dark on the gold disc and stands above the others, which are quiet', async () => {
    await renderRouter(ROUTES, { initialUrl: '/payments' });
    for (const tab of TABS) {
      const chosen = tab.title === 'Payments';
      const slot = within(await screen.findByTestId(tabTestId(tab.title))).getByTestId(
        `icon-${tabTestId(tab.title)}`,
      ) as unknown as {
        props: { style?: unknown };
        children: { props: Record<string, unknown> }[];
      };
      expect(slot.children[0]!.props.stroke).toBe(chosen ? highlight.ink : hero.quiet);
      // Lifted onto the disc, in place from the first drawing; the others rest.
      expect(translateY(slot)).toBeCloseTo(chosen ? -TAB_LIFT : 0);
    }
  });

  it('the dock is evergreen with the sheet’s corner at its top and the raised shadow, on the screen’s edge and no wider than a phone', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    const bar = barOf((await screen.findByTestId(tabTestId('Home'))) as unknown as Shown);
    expect(bar.backgroundColor).toBe(hero.fill);
    expect(bar.borderTopLeftRadius).toBe(radius.sheet);
    expect(bar.borderTopRightRadius).toBe(radius.sheet);
    expect(bar.shadowColor).toBe(shadow.raised.native.colour);
    expect(bar.elevation).toBe(shadow.raised.native.elevation);
    expect(bar.maxWidth).toBe(BAR_MAX_WIDTH);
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
    // The dock, the disc standing above its edge, and a little air.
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
