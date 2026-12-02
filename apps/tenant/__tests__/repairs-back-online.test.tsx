import type { TenantRepairView } from '@rent/contracts';
import { act, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Text } from 'react-native';
import Repairs from '../app/repairs';
import { readCache } from '../src/cache';
import { forgetRepairQueue } from '../src/repair-queue';
import { BACK_ONLINE_GAP_MS } from '../src/use-back-online';
import { AGENCY, ME } from './fixtures';

// M12 plan 4.10 (decision 15): Repairs drops its "offline" banner as soon as the connection is
// back. The M11 device test found it stayed until the tenant opened Repairs again.

type NetworkState = { isConnected: boolean | null; isInternetReachable: boolean | null };

const mockList = jest.fn();
const mockNetworkListeners: ((state: NetworkState) => void)[] = [];
const mockRemoved = jest.fn();
const mockSession = { me: ME, loading: false, ended: false, expire: jest.fn() };

jest.mock('expo-network', () => ({
  addNetworkStateListener: (listener: (state: NetworkState) => void) => {
    mockNetworkListeners.push(listener);
    return { remove: () => mockRemoved(listener) };
  },
}));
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
    tenantRepairs: {
      list: (...args: unknown[]) => mockList(...args),
      respond: jest.fn(),
      attachment: jest.fn(),
      report: jest.fn(),
      createUpload: jest.fn(),
    },
  },
}));
jest.mock('../src/repair-files', () => ({
  filesSurvive: true,
  keepFile: jest.fn(),
  keptFilePart: jest.fn(),
  forgetRequestFiles: jest.fn(),
  forgetAllRepairFiles: jest.fn(),
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

const OFFLINE = new TypeError('Network request failed');

const repair = (ticket: string): TenantRepairView => ({
  jobId: `0193a7c0-0000-7000-8000-00000000c${ticket.slice(-3)}`,
  ticket,
  status: 'reported',
  statusLabel: 'Reported',
  description: 'The kitchen tap drips.',
  category: 'plumbing',
  emergency: false,
  leaseId: '0193a7c0-0000-7000-8000-0000000000a1',
  unitCode: 'ACC-ELG-B1-05',
  visitAt: null,
  awaitingResponse: false,
  completionNote: null,
  steps: [],
  attachments: [],
  createdAt: '2026-11-05T09:00:00.000Z',
  forwarded: false,
});
const LIST = (...tickets: string[]) => [{ landlord: AGENCY, repairs: tickets.map(repair) }];

/** Every network listener the screen holds now. */
const network = (state: NetworkState) =>
  act(async () => {
    for (const listener of [...mockNetworkListeners]) listener(state);
  });
const ONLINE: NetworkState = { isConnected: true, isInternetReachable: true };
const NO_NETWORK: NetworkState = { isConnected: false, isInternetReachable: false };

/** Repairs, open while offline, showing the list last fetched with the "offline" banner. */
async function openOffline() {
  mockList.mockResolvedValueOnce(LIST('MT-0042'));
  const online = await render(<Repairs />);
  await screen.findByText(/MT-0042/);
  await waitFor(async () => expect(await readCache(ME.personId, 'repairs')).not.toBeNull());
  await online.unmount();
  mockNetworkListeners.length = 0;
  // Only the open screen's listeners from here on.
  (AppState.addEventListener as jest.Mock).mockClear();

  mockList.mockRejectedValueOnce(OFFLINE);
  await render(<Repairs />);
  expect(await screen.findByTestId('offline')).toHaveTextContent(/You are offline/);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockReset();
  forgetRepairQueue();
  mockNetworkListeners.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('M12 4.10 Repairs drops its "offline" banner as soon as the connection is back', () => {
  it('fetches the list again when the phone is back online, and the banner goes', async () => {
    await openOffline();
    expect(mockList).toHaveBeenCalledTimes(2);

    // Still no network: nothing is asked.
    await network(NO_NETWORK);
    expect(mockList).toHaveBeenCalledTimes(2);

    mockList.mockResolvedValue(LIST('MT-0042', 'MT-0045'));
    await network(ONLINE);
    await waitFor(() => expect(screen.queryByTestId('offline')).not.toBeOnTheScreen());
    expect(await screen.findByText(/MT-0045/)).toBeOnTheScreen();
    expect(mockList).toHaveBeenCalledTimes(3);
    // Online again, the screen stops listening.
    await waitFor(() => expect(mockRemoved).toHaveBeenCalled());
  });

  it('a request sent while offline that never answers does not hold the banner', async () => {
    await openOffline();
    // The tenant comes back to the app while still offline: that reload never answers.
    mockList.mockImplementationOnce(() => new Promise(() => undefined));
    const appState = (AppState.addEventListener as jest.Mock).mock.calls
      .filter(([type]) => type === 'change')
      .map(([, listener]) => listener as (state: string) => void);
    await act(async () => {
      for (const listener of appState) listener('active');
    });
    expect(mockList).toHaveBeenCalledTimes(3);

    mockList.mockResolvedValue(LIST('MT-0042'));
    await network(NO_NETWORK);
    await network(ONLINE);
    await waitFor(() => expect(screen.queryByTestId('offline')).not.toBeOnTheScreen());
    expect(mockList).toHaveBeenCalledTimes(4);
  });

  it('with the network back but the API not yet answering, it tries once more a moment later', async () => {
    await openOffline();
    jest.useFakeTimers();
    mockList.mockRejectedValueOnce(OFFLINE).mockResolvedValue(LIST('MT-0042'));
    await network(ONLINE);
    expect(mockList).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('offline')).toBeOnTheScreen();

    await act(async () => {
      jest.advanceTimersByTime(BACK_ONLINE_GAP_MS);
    });
    jest.useRealTimers();
    await waitFor(() => expect(screen.queryByTestId('offline')).not.toBeOnTheScreen());
    expect(mockList).toHaveBeenCalledTimes(4);
  });

  it('the follow-up a moment later leaves a slow load under way alone (M12 review)', async () => {
    await openOffline();
    jest.useFakeTimers();
    // On 3G the list takes longer than the gap to come back.
    let answer!: (list: unknown) => void;
    mockList.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await network(ONLINE);
    expect(mockList).toHaveBeenCalledTimes(3);

    await act(async () => {
      jest.advanceTimersByTime(BACK_ONLINE_GAP_MS);
    });
    // Not dropped and asked again: the load under way goes on.
    expect(mockList).toHaveBeenCalledTimes(3);

    jest.useRealTimers();
    await act(async () => answer(LIST('MT-0042', 'MT-0046')));
    await waitFor(() => expect(screen.queryByTestId('offline')).not.toBeOnTheScreen());
    expect(await screen.findByText(/MT-0046/)).toBeOnTheScreen();
    expect(mockList).toHaveBeenCalledTimes(3);
  });

  it('a stream of network events asks the API once, not once per event', async () => {
    await openOffline();
    jest.useFakeTimers();
    mockList.mockRejectedValue(OFFLINE);
    await network(NO_NETWORK);
    await network(ONLINE);
    await network(ONLINE);
    await network(NO_NETWORK);
    await network(ONLINE);
    expect(mockList).toHaveBeenCalledTimes(3);
  });

  it('online, the screen does not listen for the network at all', async () => {
    mockList.mockResolvedValue(LIST('MT-0042'));
    await render(<Repairs />);
    await screen.findByText(/MT-0042/);
    expect(mockNetworkListeners).toHaveLength(0);
    expect(screen.queryByTestId('offline')).not.toBeOnTheScreen();
  });
});
