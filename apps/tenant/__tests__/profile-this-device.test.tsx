import { fireEvent, render, screen, within } from '@testing-library/react-native';
import Profile from '../app/profile';
import { PushProvider } from '../src/push-context';
import { SessionProvider } from '../src/session';
import { ME } from './fixtures';

// M12 plan 4.10 (decision 15): Profile's device list marks this device (AD-06). The M11 device
// test found every session listed alike, so a tenant could not tell which one was the phone in
// their hand, and "Sign out this device" on it left the app half signed in.

const mockListSessions = jest.fn();
const mockGetSession = jest.fn();
const mockRevoke = jest.fn();
const mockMe = jest.fn();

jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(),
}));
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: {} }, easConfig: null, executionEnvironment: 'standalone' },
  ExecutionEnvironment: { Bare: 'bare', Standalone: 'standalone', StoreClient: 'storeClient' },
}));
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  usePathname: () => '/profile',
  useFocusEffect: jest.fn(),
  Redirect: () => null,
}));
jest.mock('../src/api', () => ({
  api: {
    me: { get: (...args: unknown[]) => mockMe(...args) },
    tenantMessaging: { pushConsent: jest.fn() },
  },
}));
jest.mock('../src/auth-client', () => ({
  authClient: {
    signOut: jest.fn(),
    listSessions: (...args: unknown[]) => mockListSessions(...args),
    getSession: (...args: unknown[]) => mockGetSession(...args),
    revokeSession: (...args: unknown[]) => mockRevoke(...args),
  },
}));

const LAPTOP = {
  id: 's1',
  token: 't1',
  userAgent: 'Mozilla/5.0 (Windows NT 10.0)',
  createdAt: '2026-11-01T09:00:00.000Z',
};
const PHONE = {
  id: 's2',
  token: 't2',
  userAgent: 'Android phone (Android 14)',
  createdAt: '2026-11-10T09:00:00.000Z',
};

const renderProfile = () =>
  render(
    <SessionProvider>
      <PushProvider>
        <Profile />
      </PushProvider>
    </SessionProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockMe.mockResolvedValue(ME);
  mockListSessions.mockResolvedValue({ data: [LAPTOP, PHONE], error: null });
  mockRevoke.mockResolvedValue({ data: { status: true }, error: null });
});

describe('M12 4.10 AD-06 the device list marks this device', () => {
  it('marks the session this app is signed in with, lists it first, and offers no remote sign-out on it', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { id: 's2' }, user: {} }, error: null });
    await renderProfile();

    const here = await screen.findByTestId('this-device');
    expect(here).toHaveTextContent(/Android phone \(Android 14\)/);
    expect(within(here).getByTestId('this-device-badge')).toHaveTextContent('This device');
    expect(here).toHaveTextContent(/To sign out here, use Sign out below\./);
    expect(within(here).queryByText('Sign out this device')).not.toBeOnTheScreen();

    const others = screen.getAllByTestId('device');
    expect(others).toHaveLength(1);
    expect(others[0]).toHaveTextContent(/Windows NT/);
    expect(within(others[0]!).queryByTestId('this-device-badge')).not.toBeOnTheScreen();
    // This device comes first.
    const order = screen
      .getAllByText(/Android phone|Windows NT/)
      .map((node) => String(node.props.children));
    expect(order[0]).toMatch(/Android phone/);

    // Another device still signs out from here.
    await fireEvent.press(within(others[0]!).getByText('Sign out this device'));
    expect(mockRevoke).toHaveBeenCalledWith({ token: 't1' });
  });

  it('when the API does not say which session is this one, nothing is marked and every device can be signed out', async () => {
    mockGetSession.mockRejectedValue(new TypeError('Network request failed'));
    await renderProfile();

    expect(await screen.findAllByTestId('device')).toHaveLength(2);
    expect(screen.queryByTestId('this-device')).not.toBeOnTheScreen();
    expect(screen.getAllByText('Sign out this device')).toHaveLength(2);
    expect(screen.queryByTestId('devices-error')).not.toBeOnTheScreen();
  });

  it('a session the list does not hold marks nothing', async () => {
    mockGetSession.mockResolvedValue({ data: { session: { id: 's9' }, user: {} }, error: null });
    await renderProfile();
    expect(await screen.findAllByTestId('device')).toHaveLength(2);
    expect(screen.queryByTestId('this-device-badge')).not.toBeOnTheScreen();
  });
});
