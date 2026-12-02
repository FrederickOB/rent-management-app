import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import Payments from '../app/payments';
import { openInNewTab, type BrowserWindow, type OpenedWindow } from '../src/open-url';
import { ME, TWO_LANDLORDS } from './fixtures';
import { payment, PAYMENTS } from './money-fixtures';

// M12 plan 4.10 (decision 15): a receipt opened or downloaded from the app is named by its
// receipt number. The name travels in the link's own answer: the API puts the receipt number in
// the storage link's Content-Disposition. The app's part: it opens that link exactly as it came,
// and the tab it opens on the web names the receipt while it loads.

const mockPayments = jest.fn();
const mockTenancies = jest.fn();
const mockReceipt = jest.fn();
const mockOpen = jest.fn();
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
jest.mock('../src/session', () => ({ useSession: () => mockSession }));
jest.mock('../src/api', () => ({
  api: {
    tenantApp: { tenancies: (...args: unknown[]) => mockTenancies(...args) },
    tenantMoney: {
      payments: (...args: unknown[]) => mockPayments(...args),
      receiptDownload: (...args: unknown[]) => mockReceipt(...args),
    },
  },
}));
jest.mock('../src/open-url', () => ({
  ...jest.requireActual('../src/open-url'),
  openFetchedUrl: (...args: unknown[]) => mockOpen(...args),
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

/** A storage link as the API gives it, naming the file by its receipt number. */
const NAMED_LINK =
  'https://storage.example.test/rent-documents/receipts/0193a7c0-0000-7000-8000-0000000d0057.pdf' +
  '?response-content-disposition=inline%3B%20filename%3D%22RCT-2026-000057.pdf%22' +
  '&X-Amz-Signature=r3c31pt';

beforeEach(() => {
  jest.clearAllMocks();
  mockPayments.mockResolvedValue(PAYMENTS);
  mockTenancies.mockResolvedValue(TWO_LANDLORDS);
  mockReceipt.mockResolvedValue({ url: NAMED_LINK });
  mockOpen.mockResolvedValue('opened');
});

describe('M12 4.10 BC-06 a receipt from the app is named by its receipt number', () => {
  it('the waiting tab names the receipt, and the link is fetched for that receipt', async () => {
    await render(<Payments />);
    const [agency] = await screen.findAllByTestId('landlord-payments');
    const [newest] = within(agency!).getAllByTestId('payment-row');
    await fireEvent.press(within(newest!).getByTestId('download-receipt'));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    const [fetchLink, waiting] = mockOpen.mock.calls[0] as [() => Promise<unknown>, string];
    expect(waiting).toBe('Opening receipt RCT-2026-000057…');
    await expect(fetchLink()).resolves.toEqual({ url: NAMED_LINK });
    const shown = PAYMENTS.find((p) => p.receiptNumber === 'RCT-2026-000057')!;
    expect(mockReceipt).toHaveBeenCalledWith({ receiptId: shown.receiptId });
  });

  it('a receipt without its number yet keeps the plain words', async () => {
    mockPayments.mockResolvedValue([
      payment({ receiptNumber: null, receiptId: '0193a7c0-0000-7000-8000-0000000d0099' }),
    ]);
    await render(<Payments />);
    const row = await screen.findByTestId('payment-row');
    await fireEvent.press(within(row).getByTestId('download-receipt'));
    await waitFor(() => expect(mockOpen).toHaveBeenCalledTimes(1));
    expect(mockOpen.mock.calls[0]![1]).toBe('Opening your receipt…');
  });

  it('on the web the tab is titled with the receipt number, then goes to the link exactly as given', async () => {
    const tab: OpenedWindow & { went: string[] } = {
      went: [],
      opener: {},
      closed: false,
      document: { title: '', body: { textContent: '' } },
      location: { replace: (url: string) => tab.went.push(url) },
      close: jest.fn(),
    };
    const host: BrowserWindow = { open: () => tab, location: { assign: jest.fn() } };
    const opened = openInNewTab(
      host,
      () => Promise.resolve({ url: NAMED_LINK }),
      'Opening receipt RCT-2026-000057…',
    );
    expect(tab.document.title).toBe('Opening receipt RCT-2026-000057…');
    await opened;
    // The query that names the file is kept whole.
    expect(tab.went).toEqual([NAMED_LINK]);
  });
});
