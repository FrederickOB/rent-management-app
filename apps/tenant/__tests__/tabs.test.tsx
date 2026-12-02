import { router, Stack } from 'expo-router';
import { act, cleanup, renderRouter, screen, waitFor, within } from 'expo-router/testing-library';
import { Text } from 'react-native';
import TabsLayout from '../app/(tabs)/_layout';
import { openFromOutside, TABS, tabTestId } from '../src/tabs';

// M13 plan 4.7: the tab bar, run in Expo Router's own in-memory router. The layouts are the
// app's (the tabs) or a plain stack like the app's (the root, without its session and push
// providers); each screen is a stand-in that says which it is.

const fs = jest.requireActual('fs') as { existsSync(path: string): boolean };
const root = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();

const stand = (name: string) =>
  function StandIn() {
    return <Text>{`${name} screen`}</Text>;
  };

/** The app's routes, as files: the five places in the group, the rest on the root stack. */
const ROUTES = {
  _layout: () => <Stack screenOptions={{ headerShown: false }} />,
  index: stand('Index'),
  'sign-in': stand('Sign-in'),
  'to-sign': stand('To sign'),
  'tenancy/[leaseId]': stand('Tenancy'),
  'messages/[companyId]': stand('Conversation'),
  'repairs/new': stand('New repair'),
  '(tabs)/_layout': TabsLayout,
  '(tabs)/home': stand('Home'),
  '(tabs)/payments': stand('Payments'),
  '(tabs)/repairs/index': stand('Repairs'),
  '(tabs)/messages/index': stand('Messages'),
  '(tabs)/profile': stand('Profile'),
};

/** Everything rendered, hidden or not: whether a screen is on the page at all. */
const all = { includeHiddenElements: true } as const;

/** What a tab's Back link does (app/(tabs)/payments.tsx and the others). */
const backLink = () => (router.canGoBack() ? router.back() : router.replace('/home'));

// renderRouter turns on fake timers; what the navigators left scheduled runs, then the clock is
// real again, so nothing outlives the test.
afterEach(async () => {
  await act(async () => {
    jest.runOnlyPendingTimers();
  });
  await cleanup();
  jest.useRealTimers();
});

describe('M13 the tab bar: Home, Payments, Repairs, Messages and Profile', () => {
  it('has the five places in order, each named by its label', async () => {
    expect(TABS.map((tab) => tab.title)).toEqual([
      'Home',
      'Payments',
      'Repairs',
      'Messages',
      'Profile',
    ]);
    await renderRouter(ROUTES, { initialUrl: '/home' });
    const buttons = await screen.findAllByTestId(/^tab-/);
    expect(buttons.map((button) => button.props.testID)).toEqual([
      'tab-home',
      'tab-payments',
      'tab-repairs',
      'tab-messages',
      'tab-profile',
    ]);
    for (const tab of TABS)
      expect(within(screen.getByTestId(tabTestId(tab.title))).getByText(tab.title)).toBeTruthy();
    expect(screen.getByTestId('tab-home')).toBeSelected();
    expect(screen.getByTestId('tab-payments')).not.toBeSelected();
  });

  it.each(TABS.map((tab) => [tab.href, tab.title]))(
    'keeps every address: %s opens %s, as it always did',
    async (href, title) => {
      const result = await renderRouter(ROUTES, { initialUrl: href });
      expect(result.getPathname()).toBe(href);
      expect(screen.getByText(`${title} screen`)).toBeTruthy();
      expect(screen.getByTestId(tabTestId(title))).toBeSelected();
    },
  );

  it('each place is a route file in app/(tabs)/, and the screens they open are not', () => {
    for (const tab of TABS) expect(fs.existsSync(`${root}/app/(tabs)/${tab.name}.tsx`)).toBe(true);
    for (const outside of [
      'sign-in',
      'to-sign',
      'tenancy/[leaseId]',
      'messages/[companyId]',
      'repairs/new',
    ]) {
      expect(fs.existsSync(`${root}/app/${outside}.tsx`)).toBe(true);
      expect(fs.existsSync(`${root}/app/(tabs)/${outside}.tsx`)).toBe(false);
    }
  });

  it('Home’s entries open a place in the tab bar, and its Back link returns to Home', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/home' });
    await act(async () => {
      router.push('/payments');
    });
    expect(result.getPathname()).toBe('/payments');
    expect(screen.getByTestId('tab-payments')).toBeSelected();
    // One tab bar: the place was chosen, not stacked on top of Home.
    expect(screen.getAllByTestId('tab-home', all)).toHaveLength(1);
    await act(async () => {
      backLink();
    });
    expect(result.getPathname()).toBe('/home');
    expect(screen.getByTestId('tab-home')).toBeSelected();
  });

  it('a place opened by its address goes Back to Home too', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/profile' });
    await act(async () => {
      backLink();
    });
    expect(result.getPathname()).toBe('/home');
  });

  it('a place is on the page only while it is chosen, as a screen was before the tab bar', async () => {
    await renderRouter(ROUTES, { initialUrl: '/home' });
    expect(screen.getByText('Home screen', all)).toBeTruthy();
    await act(async () => {
      router.push('/repairs');
    });
    await waitFor(() => expect(screen.queryByText('Home screen', all)).toBeNull());
    expect(screen.getByText('Repairs screen')).toBeTruthy();
    await act(async () => {
      backLink();
    });
    await waitFor(() => expect(screen.queryByText('Repairs screen', all)).toBeNull());
    expect(screen.getByText('Home screen')).toBeTruthy();
  });

  it('a tenancy, To sign and a conversation are pushed on top, with the place left beneath', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/home' });
    for (const [href, name] of [
      ['/tenancy/0193a7c0-0000-7000-8000-0000000000a1', 'Tenancy'],
      ['/to-sign', 'To sign'],
      ['/messages/0193a7c0-0000-7000-8000-0000000000c1', 'Conversation'],
    ] as const) {
      await act(async () => {
        router.push(href);
      });
      expect(result.getPathname()).toBe(href);
      expect(screen.getByText(`${name} screen`)).toBeTruthy();
      expect(screen.getByText('Home screen', all)).toBeTruthy();
      await act(async () => {
        backLink();
      });
      expect(result.getPathname()).toBe('/home');
    }
  });

  it('a new repair sent from Repairs goes back to Repairs', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/repairs' });
    await act(async () => {
      router.push('/repairs/new');
    });
    expect(result.getPathname()).toBe('/repairs/new');
    await act(async () => {
      router.dismissTo('/repairs');
    });
    expect(result.getPathname()).toBe('/repairs');
    expect(screen.getAllByTestId('tab-repairs', all)).toHaveLength(1);
  });

  it('a new repair sent from a tenancy goes to Repairs, with one tab bar', async () => {
    const fromTenancy = await renderRouter(ROUTES, { initialUrl: '/home' });
    await act(async () => {
      router.push('/tenancy/0193a7c0-0000-7000-8000-0000000000a1');
    });
    await act(async () => {
      router.push('/repairs/new?leaseId=0193a7c0-0000-7000-8000-0000000000a1');
    });
    await act(async () => {
      router.dismissTo('/repairs');
    });
    expect(fromTenancy.getPathname()).toBe('/repairs');
    expect(screen.getByText('Repairs screen')).toBeTruthy();
    expect(screen.getAllByTestId('tab-repairs', all)).toHaveLength(1);
  });

  it('a notification for a place, tapped on a pushed screen, goes to that place with one tab bar', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/home' });
    await act(async () => {
      router.push('/tenancy/0193a7c0-0000-7000-8000-0000000000a1');
    });
    await act(async () => {
      openFromOutside(router, '/payments', result.getPathname());
    });
    expect(result.getPathname()).toBe('/payments');
    expect(screen.getByText('Payments screen')).toBeTruthy();
    expect(screen.getAllByTestId('tab-payments', all)).toHaveLength(1);
    // Any other screen is pushed on top, with the place left beneath.
    await act(async () => {
      openFromOutside(router, '/to-sign', result.getPathname());
    });
    expect(result.getPathname()).toBe('/to-sign');
    expect(screen.getAllByTestId('tab-payments', all)).toHaveLength(1);
  });

  it('sign-in replaces the tabs: no tab bar once the session has ended', async () => {
    const result = await renderRouter(ROUTES, { initialUrl: '/profile' });
    await act(async () => {
      router.replace('/sign-in');
    });
    expect(result.getPathname()).toBe('/sign-in');
    await waitFor(() => expect(screen.queryAllByTestId(/^tab-/, all)).toHaveLength(0));
  });
});
