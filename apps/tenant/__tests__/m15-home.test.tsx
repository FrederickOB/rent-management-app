import { render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import Home from '../app/home';
import { initialsOf, tintFor } from '../src/avatar';
import { dueNowLabel, formatMoney, nextDueLabel, paidUntilLabel } from '../src/format';
import { readMotionSetting } from '../src/motion';
import {
  colours,
  hero,
  highlight,
  highlightEdge,
  MIN_TOUCH_TARGET,
  tints,
  type Tint,
} from '../src/theme';
import { AGENCY, LANDLORD, ME, TWO_LANDLORDS } from './fixtures';
import { BILLING } from './money-fixtures';

// M15 plan 4.2 and 4.4 (ADR-019): Home is livelier and says what it said. The greeting sits on an
// evergreen band, each landlord has its initials on a disc, the rent card has its pictures, and
// the ways in are four tiles. Every picture is decoration; every figure is whole when it appears.
// What Home says, and to whom, is home.test.tsx and money.test.tsx's business, run unchanged.

const mockBilling = jest.fn();
const mockTenancies = jest.fn();
const mockSession = { me: ME, loading: false, ended: false, expire: jest.fn() };
const mockRemembered = jest.fn<string | null, []>();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useFocusEffect: jest.fn(),
  Redirect: MockRedirect,
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: jest.fn(),
  WebBrowserResultType: { CANCEL: 'cancel', DISMISS: 'dismiss', OPENED: 'opened' },
}));
jest.mock('../src/session', () => ({ useSession: () => mockSession }));
// What the browser's storage would say at the first render (src/cache-peek.web.ts); a phone says
// nothing (src/cache-peek.ts), which is what every test here has unless it says otherwise.
jest.mock('../src/cache-peek', () => ({
  cachedTenancyCounts: () => null,
  cachedName: () => mockRemembered(),
}));
jest.mock('../src/api', () => ({
  api: {
    tenantApp: {
      tenancies: (...args: unknown[]) => mockTenancies(...args),
      signing: async () => [],
    },
    tenantMoney: { billing: (...args: unknown[]) => mockBilling(...args) },
  },
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

/** A rendered element: what these tests read of it. */
interface Shown {
  readonly type: string;
  readonly props: Record<string, unknown>;
  readonly parent: Shown | null;
  readonly children: readonly (Shown | string)[];
}

const all = { includeHiddenElements: true } as const;

const flat = (node: { props: Record<string, unknown> }) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

/** The element and everything it sits in, nearest first. */
function around(node: Shown): Shown[] {
  const found: Shown[] = [];
  for (let at: Shown | null = node; at; at = at.parent) found.push(at);
  return found;
}

const sitsOn = (node: Shown, fill: string) =>
  around(node).some((at) => flat(at).backgroundColor === fill);

/** Everything drawn inside an element, itself included. */
function inside(node: Shown): Shown[] {
  return [
    node,
    ...node.children.flatMap((child) => (typeof child === 'string' ? [] : inside(child))),
  ];
}

/** Whether a screen reader is told to pass over the element (as a phone is told). */
const hiddenFromReaders = (node: Shown) =>
  around(node).some(
    (at) =>
      at.props.importantForAccessibility === 'no-hide-descendants' &&
      at.props.accessibilityElementsHidden === true,
  );

const drawings = (node: Shown) => inside(node).filter((at) => at.type === 'RNSVGSvgView');

async function groups() {
  const found = await screen.findAllByTestId('landlord-group');
  await waitFor(() => expect(screen.getAllByTestId('tenancy-money')).toHaveLength(2));
  return found as unknown as Shown[];
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRemembered.mockReturnValue(null);
  mockTenancies.mockResolvedValue(TWO_LANDLORDS);
  mockBilling.mockImplementation(({ leaseId }: { leaseId: string }) =>
    Promise.resolve(BILLING[leaseId]),
  );
});

afterEach(async () => {
  jest.restoreAllMocks();
  await readMotionSetting();
});

describe('M15 TL-01 Home: the greeting, the landlords and the ways in', () => {
  it('the greeting is one heading, white on the evergreen band, with the same words', async () => {
    await render(<Home />);
    const heading = (await screen.findByRole('header', {
      name: 'Hello, Abena Mensah',
    })) as unknown as Shown;
    expect(heading.children).toEqual(['Hello, Abena Mensah']);
    expect(flat(heading).color).toBe(hero.ink);
    expect(sitsOn(heading, hero.fill)).toBe(true);
    expect(screen.getAllByRole('header', { name: /^Hello/ })).toHaveLength(1);
  });

  it('the person’s initials and the band’s rings are decoration', async () => {
    await render(<Home />);
    await screen.findByText('Hello, Abena Mensah');
    // A screen reader is not told the letters: the name is in the heading beside them.
    expect(screen.queryByText('AM')).toBeNull();
    const letters = screen.getByText('AM', all) as unknown as Shown;
    expect(hiddenFromReaders(letters)).toBe(true);
    expect(flat(letters).color).toBe(tints.mint.ink);
    expect(sitsOn(letters, tints.mint.fill)).toBe(true);
    const band = screen.getByTestId('band') as unknown as Shown;
    expect(drawings(band).length).toBeGreaterThan(0);
    for (const drawing of drawings(band)) expect(hiddenFromReaders(drawing)).toBe(true);
  });

  it('initials are the first letters of the first and last words that begin with a letter', () => {
    expect(initialsOf('Abena Mensah')).toBe('AM');
    expect(initialsOf('Osu Ridge Property Managers')).toBe('OM');
    expect(initialsOf('Ama Tenant (demo)')).toBe('AT');
    expect(initialsOf('  kwabena  ')).toBe('K');
    expect(initialsOf('Élodie Ébrié')).toBe('ÉÉ');
    expect(initialsOf('')).toBe('');
  });

  it('a landlord’s initials are decoration on a tint that is the same every time', async () => {
    const seen: Tint[][] = [];
    for (let showing = 0; showing < 2; showing += 1) {
      const view = await render(<Home />);
      const found = await groups();
      seen.push(
        found.map((group, index) => {
          const landlord = [AGENCY, LANDLORD][index]!;
          const disc = within(group as never).getByTestId(
            'landlord-initials',
            all,
          ) as unknown as Shown;
          expect(hiddenFromReaders(disc)).toBe(true);
          expect(within(disc as never).getByText(initialsOf(landlord.name), all)).toBeTruthy();
          const tint = tintFor(landlord.companyId);
          expect(flat(disc).backgroundColor).toBe(tints[tint].fill);
          // The group is still named for its landlord, in words.
          expect(group.props['aria-label']).toBe(`Rented from ${landlord.name}`);
          expect(within(group as never).getByRole('header', { name: landlord.name })).toBeTruthy();
          return tint;
        }),
      );
      await view.unmount();
    }
    expect(seen[1]).toEqual(seen[0]);
    expect(Object.keys(tints)).toContain(tintFor('any landlord at all'));
  });

  it('the ways in are four tiles: buttons with the names and ids they had, each 44 points or more', async () => {
    await render(<Home />);
    await groups();
    const tiles = [
      ['open-messages', 'Messages', 'sky'],
      ['open-repairs', 'Repairs', 'sand'],
      ['open-payments', 'Payments and receipts', 'mint'],
      ['open-profile', 'Profile and devices', 'rose'],
    ] as const;
    for (const [id, name, tint] of tiles) {
      const tile = screen.getByTestId(id);
      expect(screen.getByRole('button', { name })).toBe(tile);
      expect(tile).toHaveTextContent(name);
      const look = flat(tile);
      expect(Number(look.minHeight)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
      expect(Number(look.minHeight)).toBeGreaterThanOrEqual(96);
      expect(look.backgroundColor).toBe(tints[tint].fill);
      expect(flat(within(tile).getByText(name)).color).toBe(tints[tint].ink);
      // Its icon is a picture beside its name.
      for (const drawing of drawings(tile as unknown as Shown))
        expect(hiddenFromReaders(drawing)).toBe(true);
    }
  });
});

describe('NFR-PERF TL-01 Home: the greeting is its full size before the session answers', () => {
  /** Home as a browser first draws it: the session still being checked. */
  async function beforeTheSessionAnswers(check: () => void) {
    Object.assign(mockSession, { me: null, loading: true });
    try {
      await render(<Home />);
      check();
    } finally {
      Object.assign(mockSession, { me: ME, loading: false });
    }
  }

  it('greets the person last remembered here by name, with their initials', async () => {
    mockRemembered.mockReturnValue('Abena Mensah');
    await beforeTheSessionAnswers(() => {
      const heading = screen.getByRole('header', { name: /^Hello/ }) as unknown as Shown;
      expect(heading.children).toEqual(['Hello, Abena Mensah']);
      expect(screen.getByText('AM', all)).toBeTruthy();
      // Nothing of theirs is asked for until the session is known.
      expect(mockTenancies).not.toHaveBeenCalled();
    });
  });

  it('with nobody remembered, says Hello alone, with no initials', async () => {
    await beforeTheSessionAnswers(() => {
      const heading = screen.getByRole('header', { name: /^Hello/ }) as unknown as Shown;
      expect(heading.children).toEqual(['Hello']);
      expect(screen.queryByText('AM', all)).toBeNull();
    });
  });

  it('once the session answers, the name is the session’s own', async () => {
    mockRemembered.mockReturnValue('Somebody Else');
    await render(<Home />);
    const heading = (await screen.findByRole('header', { name: /^Hello/ })) as unknown as Shown;
    expect(heading.children).toEqual(['Hello, Abena Mensah']);
  });
});

describe('M15 TL-01 Home: the rent card’s pictures', () => {
  it('with rent due: a gradient and a building over the hero’s own fill, both decoration', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const money = within(agency as never).getByTestId('tenancy-money') as unknown as Shown;
    // The hero's flat evergreen is still there, under the gradient.
    const lead = money.parent!;
    expect(flat(lead).backgroundColor).toBe(hero.fill);
    const pictures = drawings(lead).filter((drawing) => !around(drawing).includes(money));
    expect(pictures).toHaveLength(2);
    for (const picture of pictures) expect(hiddenFromReaders(picture)).toBe(true);
    // Nothing is drawn inside the figures themselves but the month strip, which has no drawing.
    expect(drawings(money)).toEqual([]);
  });

  it('Pay stands on an edge of a gold of its own, inside the one gold button', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const pay = within(agency as never).getByTestId('pay') as unknown as Shown;
    expect(flat(pay).backgroundColor).toBe(highlight.fill);
    const edges = inside(pay).filter((at) => flat(at).backgroundColor === highlightEdge);
    expect(edges).toHaveLength(1);
    expect(highlightEdge).not.toBe(highlight.fill);
    // Its words are still its name, read once.
    expect(pay as never).toHaveAccessibleName('Pay rent');
    expect(pay as never).toHaveTextContent(/^Pay rent$/);
  });

  it('with nothing due: the card stays white, with a check beside the words that say so', async () => {
    await render(<Home />);
    const [, landlord] = await groups();
    const own = within(landlord as never);
    const money = own.getByTestId('tenancy-money') as unknown as Shown;
    expect(sitsOn(money, hero.fill)).toBe(false);
    const due = own.getByTestId('due-now') as unknown as Shown;
    expect(due as never).toHaveTextContent('Due nowNothing due now');
    const checks = drawings(due);
    expect(checks).toHaveLength(1);
    expect(hiddenFromReaders(checks[0]!)).toBe(true);
    expect(flat(own.getByText('Nothing due now')).color).toBe(colours.foreground);
    // A mint wash behind the figures, and no building: that is the hero's.
    const washes = drawings(money.parent!).filter((drawing) => !around(drawing).includes(money));
    expect(washes).toHaveLength(1);
    expect(hiddenFromReaders(washes[0]!)).toBe(true);
  });
});

describe('M15 CLAUDE.md 4 a figure never animates', () => {
  const figures = ['due-now', 'paid-until', 'next-due', 'payment-reference'] as const;

  it('each figure is whole the moment it appears, and equal to what the API sent', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await readMotionSetting();
    await render(<Home />);
    // The first drawing in which an amount is on the screen at all: it is the whole amount.
    const [first] = await screen.findAllByTestId('due-now');
    const agency = BILLING[TWO_LANDLORDS[0]!.tenancies[0]!.leaseId]!;
    expect(first).toHaveTextContent(`Due now${formatMoney(agency.dueNowMinor)}`);
    const found = await groups();
    for (const [index, group] of found.entries()) {
      const sent = BILLING[TWO_LANDLORDS[index]!.tenancies[0]!.leaseId]!;
      const own = within(group as never);
      // What the API sent, formatted, and all of it: the label and nothing between.
      expect(own.getByTestId('due-now')).toHaveTextContent(
        `Due now${dueNowLabel(sent.dueNowMinor)}`,
      );
      expect(own.getByTestId('paid-until')).toHaveTextContent(
        `Paid until${paidUntilLabel(sent.paidUntil, sent.partial)}`,
        { exact: false },
      );
      expect(own.getByTestId('payment-reference')).toHaveTextContent(
        `Payment reference ${sent.paymentReference}`,
      );
      if (sent.nextDue)
        expect(own.getByTestId('next-due')).toHaveTextContent(
          `Next payment${nextDueLabel(sent.nextDue)}`,
        );
    }
  });

  it('nothing between a figure and its card moves, and no figure is an animated text', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await readMotionSetting();
    await render(<Home />);
    for (const group of await groups()) {
      const money = within(group as never).getByTestId('tenancy-money') as unknown as Shown;
      for (const id of figures) {
        const figure = within(group as never).queryByTestId(id) as unknown as Shown | null;
        if (!figure) continue;
        const between = around(figure).slice(0, around(figure).indexOf(money) + 1);
        for (const at of [...between, ...inside(figure)])
          expect(flat(at).transform).toBeUndefined();
      }
    }
    // The one text on Home that moves is Pay's own words, which are not a figure.
    const moving = inside(screen.getByTestId('screen-scroll') as unknown as Shown).filter(
      (at) => at.type === 'Text' && flat(at).transform !== undefined,
    );
    expect(moving.map((at) => at.children.join(''))).toEqual(['Pay rent']);
  });
});

describe('M15 TL-12 Home keeps each landlord’s records apart', () => {
  it('one group for each landlord, and every amount sits in exactly one of them', async () => {
    await render(<Home />);
    const found = await groups();
    expect(found).toHaveLength(TWO_LANDLORDS.length);
    const amounts = screen.getAllByText(/GH₵/, all) as unknown as Shown[];
    expect(amounts.length).toBeGreaterThan(0);
    for (const amount of amounts) {
      const holders = around(amount).filter((at) => at.props.testID === 'landlord-group');
      expect(holders).toHaveLength(1);
    }
  });

  it('the band and the tiles say nothing of money, so nothing is totalled or compared', async () => {
    await render(<Home />);
    const found = await groups();
    const page = inside(screen.getByTestId('screen-scroll') as unknown as Shown);
    const outside = page.filter(
      (at) => at.type === 'Text' && !around(at).some((holder) => found.includes(holder)),
    );
    const words = outside.map((at) =>
      at.children.filter((child) => typeof child === 'string').join(''),
    );
    expect(words.length).toBeGreaterThan(0);
    for (const line of words) expect(line).not.toMatch(/GH₵|\d[\d,]*\.\d{2}/);
  });

  it('a landlord’s tint comes from that landlord alone', () => {
    // Its own id, and nothing about the other landlord or the tenant, decides it.
    expect(tintFor(AGENCY.companyId)).toBe(tintFor(AGENCY.companyId));
    expect(Object.keys(tints)).toContain(tintFor(LANDLORD.companyId));
  });
});
