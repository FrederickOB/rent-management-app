import { render, screen, waitFor, within } from '@testing-library/react-native';
import { shadow, type } from '@rent/tokens';
import { StyleSheet, Text } from 'react-native';
import Home from '../app/home';
import Payments from '../app/payments';
import { colours, hero, highlight, MIN_TOUCH_TARGET, monoFamily, radius, soft } from '../src/theme';
import { IconButton } from '../src/ui';
import { ME, TWO_LANDLORDS } from './fixtures';
import { billing, BILLING, PAYMENTS } from './money-fixtures';

// M14 plan 4.5: the tenant app's new look, where it carries meaning. Rent that is due leads its
// tenancy on an evergreen hero with Pay in gold; nothing due is a plain white card. A receipt is
// a 44-point icon button that keeps its name (decision 8a). What the screens say, and to whom, is
// home.test.tsx, money.test.tsx and payments.test.tsx's business, and they run unchanged.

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
const mockAnswers = { tenancies: () => TWO_LANDLORDS, payments: () => PAYMENTS };
jest.mock('../src/api', () => ({
  api: {
    tenantApp: { tenancies: async () => mockAnswers.tenancies(), signing: async () => [] },
    tenantMoney: {
      billing: (...args: unknown[]) => mockBilling(...args),
      payments: async () => mockAnswers.payments(),
    },
  },
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

/** A rendered element: what these tests read of it. */
interface Shown {
  readonly props: Record<string, unknown>;
  readonly parent: Shown | null;
}

const flat = (node: Shown) =>
  (StyleSheet.flatten(node.props.style as never) ?? {}) as Record<string, unknown>;

/** Whether the element, or anything it sits in, is filled with this colour. */
function sitsOn(node: Shown, fill: string): boolean {
  for (let at: Shown | null = node; at; at = at.parent)
    if (flat(at).backgroundColor === fill) return true;
  return false;
}

async function groups() {
  const found = await screen.findAllByTestId('landlord-group');
  await waitFor(() => expect(screen.getAllByTestId('tenancy-money')).toHaveLength(2));
  return found;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockBilling.mockImplementation(({ leaseId }: { leaseId: string }) =>
    Promise.resolve(BILLING[leaseId]),
  );
});

describe('M14 4.5 TL-01 Home: rent that is due leads its tenancy on a hero', () => {
  it('the figure is white on evergreen, at a hero size, with its label before it', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);
    const money = own.getByTestId('tenancy-money') as unknown as Shown;
    expect(sitsOn(money, hero.fill)).toBe(true);

    const figure = flat(own.getByText('GH₵2,200.00') as unknown as Shown);
    const label = flat(own.getByText('Due now') as unknown as Shown);
    expect(figure.color).toBe(hero.ink);
    expect(label.color).toBe(hero.quiet);
    expect([type.hero.size, type.figure.size, type.title.size]).toContain(figure.fontSize);
    expect(Number(figure.fontSize)).toBeGreaterThan(Number(label.fontSize));
    expect(own.getByTestId('due-now')).toHaveTextContent('Due nowGH₵2,200.00');
  });

  it('Pay is gold there, the one action the hero exists for, and still 44 points tall', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const pay = within(agency!).getByTestId('pay');
    expect(flat(pay as unknown as Shown).backgroundColor).toBe(highlight.fill);
    expect(flat(within(pay).getByText('Pay rent') as unknown as Shown).color).toBe(highlight.ink);
    expect(Number(flat(pay as unknown as Shown).minHeight)).toBeGreaterThanOrEqual(
      MIN_TOUCH_TARGET,
    );
    expect(pay).toHaveAccessibleName('Pay rent');
  });

  it('its other lines read on evergreen too, the reference in the phone’s monospace', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);
    for (const id of ['paid-until', 'next-due', 'payment-reference'])
      expect(sitsOn(own.getByTestId(id) as unknown as Shown, hero.fill)).toBe(true);
    expect(flat(own.getByText('Paid until 31 October 2026') as unknown as Shown).color).toBe(
      hero.ink,
    );
    expect(flat(own.getByTestId('payment-reference') as unknown as Shown).color).toBe(hero.quiet);
    expect(own.getByTestId('payment-reference')).toHaveTextContent('Payment reference ELG105-4K');
    expect(flat(own.getByText('ELG105-4K') as unknown as Shown).fontFamily).toBe(monoFamily);
  });

  it('the card it leads has the hero’s corner and depth; the lease’s terms stay on white', async () => {
    await render(<Home />);
    const [agency] = await groups();
    const own = within(agency!);
    const card = flat(own.getByTestId('tenancy-row') as unknown as Shown);
    expect(card.borderRadius).toBe(radius.sheet);
    expect(card.shadowColor).toBe(shadow.raised.native.colour);
    expect(card.elevation).toBe(shadow.raised.native.elevation);
    const terms = own.getByTestId('tenancy-card') as unknown as Shown;
    expect(sitsOn(terms, hero.fill)).toBe(false);
    expect(flat(terms).backgroundColor).toBe(colours.card);
    // The unit code is said once, on the row that opens the lease.
    expect(within(own.getByTestId('tenancy-card')).getByText('ACC-ELG-B1-05')).toBeOnTheScreen();
  });
});

describe('M14 4.5 TL-01 Home: with nothing due, a plain white card', () => {
  it('no hero, no depth and no gold; the same lines in the page’s own colours', async () => {
    await render(<Home />);
    const [, landlord] = await groups();
    const other = within(landlord!);
    expect(sitsOn(other.getByTestId('tenancy-money') as unknown as Shown, hero.fill)).toBe(false);
    const card = flat(other.getByTestId('tenancy-row') as unknown as Shown);
    expect(card.borderRadius).toBe(radius.card);
    expect(card.borderColor).toBe(colours.border);
    expect(card.shadowColor).toBeUndefined();
    expect(flat(other.getByText('Nothing due now') as unknown as Shown).color).toBe(
      colours.foreground,
    );
    expect(flat(other.getByTestId('cannot-pay') as unknown as Shown).color).toBe(
      colours.mutedForeground,
    );
  });

  it('Pay, where a landlord takes payments ahead, is the usual evergreen', async () => {
    mockBilling.mockImplementation(({ leaseId }: { leaseId: string }) =>
      Promise.resolve(billing({ leaseId, dueNowMinor: 0, canPay: true })),
    );
    await render(<Home />);
    const [agency] = await groups();
    const pay = within(agency!).getByTestId('pay') as unknown as Shown;
    expect(flat(pay).backgroundColor).toBe(colours.primary);
    expect(sitsOn(pay, hero.fill)).toBe(false);
  });

  it('gold appears on a hero and nowhere else', async () => {
    await render(<Home />);
    await groups();
    const gold: Shown[] = [];
    const visit = (node: Shown & { readonly children?: readonly unknown[] }) => {
      if (flat(node).backgroundColor === highlight.fill) gold.push(node);
      for (const child of node.children ?? [])
        if (typeof child === 'object' && child !== null) visit(child as Shown);
    };
    visit(screen.root as unknown as Shown);
    expect(gold).toHaveLength(1);
    expect(sitsOn(gold[0]!, hero.fill)).toBe(true);
  });
});

describe('M14 decision 8a NFR-A Payments: the receipt is a 44-point icon button', () => {
  it('is a button named "Download the receipt", 44 points each way, with no words of its own', async () => {
    await render(<Payments />);
    const [row] = await screen.findAllByTestId('payment-row');
    const button = within(row!).getByTestId('download-receipt');
    expect(button).toHaveAccessibleName('Download the receipt');
    expect(button.props.accessibilityRole).toBe('button');
    const box = flat(button as unknown as Shown);
    expect(Number(box.width)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(Number(box.height)).toBeGreaterThanOrEqual(MIN_TOUCH_TARGET);
    expect(button).toHaveTextContent('');
  });

  it('keeps its name while the receipt is fetched', async () => {
    await render(
      <IconButton label="Download the receipt" icon="download" busy onPress={() => undefined} />,
    );
    const button = screen.getByRole('button');
    expect(button).toHaveAccessibleName('Download the receipt');
    expect(button.props.accessibilityState).toEqual({ busy: true, disabled: true });
  });

  it('each row leads with how it was paid, drawn on a mint tile beside the words that say it', async () => {
    await render(<Payments />);
    const rows = await screen.findAllByTestId('payment-row');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      const tile = within(row).getByTestId('method-icon') as unknown as Shown;
      expect(flat(tile).backgroundColor).toBe(soft.fill);
    }
    // The drawing is decoration: the line under it still names the method, whole.
    expect(rows[0]).toHaveTextContent(/1 November 2026 · Card · ACC-ELG-B1-05/);
  });

  it('the receipt number is in the phone’s monospace, inside its line', async () => {
    await render(<Payments />);
    const [row] = await screen.findAllByTestId('payment-row');
    const line = within(row!).getByTestId('receipt-number');
    expect(line).toHaveTextContent('Receipt RCT-2026-000057');
    expect(flat(within(line).getByText('RCT-2026-000057') as unknown as Shown).fontFamily).toBe(
      monoFamily,
    );
  });
});
