import { Stack } from 'expo-router';
import { act, cleanup, renderRouter, screen, within } from 'expo-router/testing-library';
import { StyleSheet, Text } from 'react-native';
import TabsLayout from '../app/(tabs)/_layout';
import { pillTestId, TABS, tabTestId } from '../src/tabs';
import { hero, highlight } from '../src/theme';

// M14 plan 4.5 and decision 7: an icon above each tab's label, the chosen tab on a pill. The
// tabs themselves (order, addresses, Back) are tabs.test.tsx's business and run there unchanged.
// M15 (ADR-019, the founder's approvals of 2026-12-09) changed two assertions here, both in the
// test of the chosen tab. The pill was mint and drawn by each tab; it is a gold disc, one element
// that sits under the chosen tab. The words were dark and grey on a white bar; they are white and
// mint on the evergreen dock. Their weights, and that the chosen tab differs, are as they were.

const stand = (name: string) =>
  function StandIn() {
    return <Text>{`${name} screen`}</Text>;
  };

const ROUTES = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  '(tabs)/_layout': TabsLayout,
  '(tabs)/home': stand('Home'),
  '(tabs)/payments': stand('Payments'),
  '(tabs)/repairs/index': stand('Repairs'),
  '(tabs)/messages/index': stand('Messages'),
  '(tabs)/profile': stand('Profile'),
};

/** A rendered element and what it holds. */
interface Drawn {
  readonly props: Record<string, unknown>;
  readonly children: readonly Drawn[];
}

const flat = (node: { props: { style?: unknown } }) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

afterEach(async () => {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  await cleanup();
  jest.useRealTimers();
});

describe('M14 decision 7 the tab bar: an icon above every label', () => {
  it('every tab has its icon and keeps its label as its name', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    for (const tab of TABS) {
      const button = within(await screen.findByTestId(tabTestId(tab.title)));
      expect(button.getAllByTestId(`icon-${tabTestId(tab.title)}`)).toHaveLength(1);
      // The words alone are what the tab says: the icon adds nothing a screen reader reads.
      expect(screen.getByTestId(tabTestId(tab.title))).toHaveTextContent(tab.title);
      expect(button.getByText(tab.title)).toBeTruthy();
    }
  });

  it('the chosen tab has a gold disc under its icon and heavier words; the others have neither', async () => {
    await renderRouter(ROUTES, { initialUrl: '/payments' });
    for (const tab of TABS) {
      const chosen = tab.title === 'Payments';
      const button = within(await screen.findByTestId(tabTestId(tab.title)));
      const pill = screen.queryByTestId(pillTestId(tab.title));
      const words = flat(button.getByText(tab.title));
      expect(pill ? flat(pill).backgroundColor : undefined).toBe(
        chosen ? highlight.fill : undefined,
      );
      expect(words.fontWeight).toBe(chosen ? '600' : '400');
      expect(words.color).toBe(chosen ? hero.ink : hero.quiet);
    }
  });

  it('the icon is decoration: a screen reader reads the tab’s name once, without it', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    for (const tab of TABS) {
      const pill = within(await screen.findByTestId(tabTestId(tab.title))).getByTestId(
        `icon-${tabTestId(tab.title)}`,
      ) as unknown as Drawn;
      const [icon] = pill.children;
      expect(icon).toBeDefined();
      expect(icon!.props.accessible).toBe(false);
      expect(icon!.props.accessibilityElementsHidden).toBe(true);
      expect(icon!.props.importantForAccessibility).toBe('no-hide-descendants');
    }
  });
});
