import { addDays, addMonths, parseBusinessDate, toIsoDate } from '@rent/domain/dates';
import { render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import Home from '../app/home';
import { monthsPaidLabel, STRIP_MONTHS, termStrip } from '../src/format';
import { colours, hero } from '../src/theme';
import { ME, TWO_LANDLORDS } from './fixtures';
import { AGENCY_LEASE, billing, BILLING, LANDLORD_LEASE, type Billing } from './money-fixtures';

// M14 plan 12.5 (part d): under paid-until, the strip of the term's months and "3 of 12 months
// paid". Which months are paid is the API's answer (`term`, from the paid-until walk); the app
// only draws it. An API from before part d sends no `term`, and the card is as it was.

const mockBilling = jest.fn();
const mockSession = { me: ME, loading: false, ended: false, expire: jest.fn() };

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
/** What the API answers, read when a screen asks (the mock factory runs before this is set). */
const mockAnswers = { tenancies: () => TWO_LANDLORDS };
jest.mock('../src/api', () => ({
  api: {
    tenantApp: { tenancies: async () => mockAnswers.tenancies(), signing: async () => [] },
    tenantMoney: { billing: (...args: unknown[]) => mockBilling(...args) },
  },
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

/** A rendered element: what these tests read of it. */
interface Shown {
  readonly props: Record<string, unknown>;
  readonly parent: Shown | null;
  readonly children: readonly (Shown | string)[];
}

const flat = (node: Shown) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

/** Everything rendered, hidden from screen readers or not. */
const all = { includeHiddenElements: true } as const;

/** A term of `months` rent months from `start`, the first `paid` of them paid, as the API sends it. */
function term(start: string, months: number, paid: number): NonNullable<Billing['term']> {
  const first = parseBusinessDate(start);
  return {
    months,
    paidMonths: paid,
    periods: Array.from({ length: months }, (_, index) => ({
      periodStart: toIsoDate(addMonths(first, index)),
      periodEnd: toIsoDate(addDays(addMonths(first, index + 1), -1)),
      paid: index < paid,
    })),
  };
}

/** The strip's marks, in order: the fill of each, and the fill of the half inside it, if any. */
function marksOf(strip: Shown): { fill: unknown; half: unknown; halfWidth: unknown }[] {
  return strip.children.map((child) => {
    const mark = child as Shown;
    const inner = mark.children[0] as Shown | undefined;
    return {
      fill: flat(mark).backgroundColor,
      half: inner ? flat(inner).backgroundColor : null,
      halfWidth: inner ? flat(inner).width : null,
    };
  });
}

function answer(leases: Record<string, Billing>) {
  mockBilling.mockImplementation(({ leaseId }: { leaseId: string }) =>
    Promise.resolve(leases[leaseId]),
  );
}

async function groups() {
  const found = await screen.findAllByTestId('landlord-group');
  await waitFor(() => expect(screen.getAllByTestId('tenancy-money')).toHaveLength(2));
  return found;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('BC-07 TL-01 the months of the term, in words and marks', () => {
  it('counts the whole term in words, however long it is', () => {
    expect(monthsPaidLabel({ months: 12, paidMonths: 3 })).toBe('3 of 12 months paid');
    expect(monthsPaidLabel({ months: 24, paidMonths: 2 })).toBe('2 of 24 months paid');
    expect(monthsPaidLabel({ months: 12, paidMonths: 0 })).toBe('0 of 12 months paid');
    expect(monthsPaidLabel({ months: 1, paidMonths: 1 })).toBe('1 of 1 month paid');
  });

  it('marks each month as the API says: paid, partly paid (the month `partial` names) or not', () => {
    const strip = termStrip(
      term('2026-08-15', 12, 3),
      { monthStart: '2026-11-15' },
      '2026-11-20T09:00:00.000Z',
    );
    expect(strip?.marks).toEqual([
      'paid',
      'paid',
      'paid',
      'part',
      ...Array.from({ length: 8 }, () => 'open'),
    ]);
    // The whole term is on the strip, so nothing needs saying about which months it shows.
    expect(strip?.from).toBeNull();
    expect(termStrip(term('2026-08-15', 12, 3), null, '2026-11-20T09:00:00.000Z')?.marks[3]).toBe(
      'open',
    );
  });

  it('shows a short term whole, and nothing without a term', () => {
    expect(termStrip(term('2026-08-01', 6, 6), null, '2026-11-20T09:00:00.000Z')).toEqual({
      marks: Array.from({ length: 6 }, () => 'paid'),
      from: null,
    });
    expect(termStrip(undefined, null, '2026-11-20T09:00:00.000Z')).toBeNull();
    expect(
      termStrip({ months: 0, paidMonths: 0, periods: [] }, null, '2026-11-20T09:00:00.000Z'),
    ).toBeNull();
  });

  it('shows twelve months of a longer term: the lease year the figures’ own day falls in', () => {
    const twoYears = term('2026-05-15', 24, 14);
    const yearOne = termStrip(twoYears, null, '2026-11-03T09:15:00.000Z');
    expect(yearOne?.marks).toEqual(Array.from({ length: STRIP_MONTHS }, () => 'paid'));
    expect(yearOne?.from).toBe('2026-05-15');

    const yearTwo = termStrip(twoYears, { monthStart: '2027-07-15' }, '2027-06-01T12:00:00.000Z');
    expect(yearTwo?.marks).toEqual([
      'paid',
      'paid',
      'part',
      ...Array.from({ length: 9 }, () => 'open'),
    ]);
    expect(yearTwo?.from).toBe('2027-05-15');
  });

  it('turns to the next lease year on its first day, by the product’s zone, not the phone’s', () => {
    const twoYears = term('2026-01-01', 24, 0);
    expect(termStrip(twoYears, null, '2026-12-31T23:59:59.000Z')?.from).toBe('2026-01-01');
    expect(termStrip(twoYears, null, '2027-01-01T00:00:00.000Z')?.from).toBe('2027-01-01');
  });

  it('is the first year before the lease starts and the last after it ends', () => {
    const twoYears = term('2026-05-15', 24, 0);
    expect(termStrip(twoYears, null, '2026-04-01T09:00:00.000Z')?.from).toBe('2026-05-15');
    expect(termStrip(twoYears, null, '2029-01-01T09:00:00.000Z')?.from).toBe('2027-05-15');
    // A time that cannot be read: the first year, never a crash.
    expect(termStrip(twoYears, null, 'not a time')?.from).toBe('2026-05-15');
  });

  it('ends a term that is not whole years on a full twelve months', () => {
    const eighteen = term('2026-01-01', 18, 13);
    const early = termStrip(eighteen, null, '2026-03-10T09:00:00.000Z');
    expect(early?.from).toBe('2026-01-01');
    const late = termStrip(eighteen, null, '2027-03-10T09:00:00.000Z');
    expect(late?.marks).toHaveLength(STRIP_MONTHS);
    expect(late?.from).toBe('2026-07-01');
    expect(late?.marks).toEqual([
      ...Array.from({ length: 7 }, () => 'paid'),
      ...Array.from({ length: 5 }, () => 'open'),
    ]);
  });
});

describe('BC-07 TL-01 M14 12.5 Home: the months of the term under paid-until', () => {
  it('on the hero: twelve marks, the paid ones white, and the count in words', async () => {
    answer({
      ...BILLING,
      [AGENCY_LEASE]: billing({ term: term('2026-08-01', 12, 3) }),
    });
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);

    expect(own.getByTestId('months-paid')).toHaveTextContent(/^3 of 12 months paid$/);
    expect(flat(own.getByTestId('months-paid') as unknown as Shown).color).toBe(hero.quiet);

    const marks = marksOf(own.getByTestId('month-strip', all) as unknown as Shown);
    expect(marks).toHaveLength(12);
    expect(marks.slice(0, 3).every((mark) => mark.fill === hero.ink)).toBe(true);
    expect(marks.slice(3).every((mark) => mark.fill === hero.line)).toBe(true);
    expect(marks.every((mark) => mark.half === null)).toBe(true);
  });

  it('sits between paid-until and the next payment, and the lines around it stay as they were', async () => {
    answer({
      ...BILLING,
      [AGENCY_LEASE]: billing({ term: term('2026-08-01', 12, 3) }),
    });
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);
    const money = own.getByTestId('tenancy-money') as unknown as Shown;
    const order = money.children
      .map((child) => (typeof child === 'string' ? null : child.props.testID))
      .filter((id) => typeof id === 'string');
    expect(order.indexOf('term')).toBe(order.indexOf('paid-until') + 1);
    expect(order.indexOf('next-due')).toBe(order.indexOf('term') + 1);

    expect(own.getByTestId('due-now')).toHaveTextContent('Due nowGH₵2,200.00');
    expect(own.getByTestId('paid-until')).toHaveTextContent('Paid untilPaid until 31 October 2026');
    expect(own.getByTestId('next-due')).toHaveTextContent(
      'Next paymentGH₵2,200.00 on 1 December 2026',
    );
    expect(own.getByTestId('pay')).toHaveAccessibleName('Pay rent');
  });

  it('is a picture only: a screen reader gets the words, not the marks', async () => {
    answer({
      ...BILLING,
      [AGENCY_LEASE]: billing({ term: term('2026-08-01', 12, 3) }),
    });
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);
    expect(own.queryByTestId('month-strip')).toBeNull();
    expect(own.getByTestId('month-strip', all)).toBeTruthy();
    expect(own.getByText('3 of 12 months paid')).toBeOnTheScreen();
  });

  it('with nothing due, on the white card: paid in green, the partly paid month half filled', async () => {
    answer({
      ...BILLING,
      [LANDLORD_LEASE]: {
        ...BILLING[LANDLORD_LEASE]!,
        // Year two of the lease: twelve months paid, and part of the thirteenth.
        fetchedAt: '2027-05-20T09:15:01.000Z',
        term: term('2026-05-15', 24, 12),
      },
    });
    await render(<Home />);
    const [, landlord] = await groups();
    const other = within(landlord!);

    expect(other.getByTestId('months-paid')).toHaveTextContent(
      /^12 of 24 months paid\. The strip shows the 12 months from 15 May 2027\.$/,
    );
    const marks = marksOf(other.getByTestId('month-strip', all) as unknown as Shown);
    expect(marks).toHaveLength(12);
    expect(marks[0]).toEqual({ fill: colours.border, half: colours.primary, halfWidth: '50%' });
    expect(marks.slice(1).every((mark) => mark.fill === colours.border && !mark.half)).toBe(true);
    // The part month's amount is still in words, on the paid-until line.
    expect(other.getByTestId('paid-until')).toHaveTextContent(
      /GH₵1,200\.50 paid towards the month from 15 May 2027$/,
    );
  });

  it('a lease longer than twelve months says which twelve the strip shows', async () => {
    answer({
      ...BILLING,
      [LANDLORD_LEASE]: { ...BILLING[LANDLORD_LEASE]!, term: term('2026-05-15', 24, 12) },
    });
    await render(<Home />);
    const [, landlord] = await groups();
    const other = within(landlord!);
    expect(other.getByTestId('months-paid')).toHaveTextContent(
      /^12 of 24 months paid\. The strip shows the 12 months from 15 May 2026\.$/,
    );
    const marks = marksOf(other.getByTestId('month-strip', all) as unknown as Shown);
    expect(marks.every((mark) => mark.fill === colours.primary)).toBe(true);
  });

  it('an API from before part d sends no term: no strip, no count, the card as it was', async () => {
    answer(BILLING);
    await render(<Home />);
    const [agency, landlord] = await groups();
    for (const group of [agency!, landlord!]) {
      const card = within(group);
      expect(card.queryByTestId('term', all)).toBeNull();
      expect(card.queryByTestId('month-strip', all)).toBeNull();
      expect(card.queryByTestId('months-paid')).toBeNull();
      expect(card.queryByText(/months? paid$/)).toBeNull();
    }
    const money = within(agency!).getByTestId('tenancy-money') as unknown as Shown;
    const order = money.children
      .map((child) => (typeof child === 'string' ? null : child.props.testID))
      .filter((id) => typeof id === 'string');
    expect(order).toEqual(['due-now', 'paid-until', 'next-due', 'pay', 'payment-reference']);
  });
});
