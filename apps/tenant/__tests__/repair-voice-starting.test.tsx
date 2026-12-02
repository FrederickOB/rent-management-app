import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Text } from 'react-native';
import ReportRepair from '../app/repairs/new';
import { forgetRepairQueue } from '../src/repair-queue';
import { ME, TWO_LANDLORDS } from './fixtures';

// M12 plan 4.10 (decision 15): on the repair screen, the voice note button says the microphone
// is starting, and the screen says plainly when it never answers or sends no sound. The recorder
// is mocked here (its own timing is tested in voice-recorder-start.test.tsx).

const mockSession = { me: ME, loading: false, ended: false, expire: jest.fn() };
const mockTenancies = jest.fn();
const mockStart = jest.fn();
const mockRecorder: {
  silent: (() => void) | undefined;
  setSettling: ((settling: boolean) => void) | undefined;
} = { silent: undefined, setSettling: undefined };

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    canGoBack: () => true,
  }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: jest.fn(),
  Redirect: MockRedirect,
}));
jest.mock('../src/session', () => ({ useSession: () => mockSession }));
jest.mock('../src/api', () => ({
  api: {
    tenantApp: { tenancies: (...args: unknown[]) => mockTenancies(...args) },
    tenantRepairs: { list: async () => [], createUpload: jest.fn(), report: jest.fn() },
  },
}));
jest.mock('../src/repair-files', () => ({
  filesSurvive: true,
  keepFile: jest.fn(),
  keptFilePart: jest.fn(),
  forgetRequestFiles: jest.fn(),
  forgetAllRepairFiles: jest.fn(),
}));
jest.mock('../src/repair-capture', () => ({
  canUseCamera: true,
  canRecordVoice: true,
  voiceFileInput: false,
  VOICE_SECONDS: 180,
  takeWithCamera: jest.fn(),
  chooseFromLibrary: jest.fn(),
  chooseVoiceFile: async () => ({ status: 'cancelled' }),
  useVoiceRecorder: (_onAutoStop: unknown, onNoAnswer?: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- inside the mock factory
    const { useState } = require('react') as {
      useState: <T>(initial: T) => [T, (next: T) => void];
    };
    const [starting, setStarting] = useState(false);
    const [recording, setRecording] = useState(false);
    const [settling, setSettling] = useState(false);
    mockRecorder.setSettling = setSettling;
    mockRecorder.silent = () => {
      setRecording(false);
      onNoAnswer?.();
    };
    return {
      supported: true,
      starting,
      settling,
      recording,
      seconds: 0,
      start: async () => {
        setStarting(true);
        const started = (await mockStart()) as string;
        setStarting(false);
        if (started === 'started') setRecording(true);
        return started;
      },
      stop: async () => {
        setRecording(false);
        return null;
      },
    };
  },
}));

function MockRedirect({ href }: { href: string }) {
  return <Text>Redirected to {href}</Text>;
}

beforeEach(() => {
  jest.clearAllMocks();
  forgetRepairQueue();
  mockTenancies.mockResolvedValue(TWO_LANDLORDS);
});

async function openTheScreen() {
  await render(<ReportRepair />);
  await screen.findAllByTestId('choose-tenancy');
}

describe('M12 4.10 MI-01 the voice note button shows the microphone starting', () => {
  it('says "Starting the microphone…" until it records, and a second tap does nothing', async () => {
    let answer!: (value: string) => void;
    mockStart.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await openTheScreen();

    await fireEvent.press(screen.getByTestId('record-voice'));
    const button = screen.getByTestId('record-voice');
    expect(screen.getByLabelText('Starting the microphone…')).toBeOnTheScreen();
    expect(button.props.accessibilityState).toMatchObject({ busy: true });
    expect(screen.getByTestId('voice-starting')).toHaveTextContent(
      'Starting the microphone… Recording begins in a moment.',
    );
    await fireEvent.press(button);
    expect(mockStart).toHaveBeenCalledTimes(1);

    await act(async () => answer('started'));
    await waitFor(() =>
      expect(screen.getByTestId('record-voice')).toHaveTextContent(/Stop recording/),
    );
    expect(screen.queryByTestId('voice-starting')).not.toBeOnTheScreen();
  });

  it('a microphone that never answers is said plainly, and the button is ready again', async () => {
    mockStart.mockResolvedValueOnce('no_answer');
    await openTheScreen();
    await fireEvent.press(screen.getByTestId('record-voice'));
    expect(await screen.findByTestId('repair-problem')).toHaveTextContent(
      'The microphone did not respond, so nothing is being recorded. Try again. If it happens again, close the app and open it again.',
    );
    expect(screen.getByTestId('record-voice')).toHaveTextContent('Record a voice note');
    expect(screen.queryByTestId('voice-starting')).not.toBeOnTheScreen();
  });

  it('a recording that gets no sound is stopped, and the screen says nothing was kept', async () => {
    mockStart.mockResolvedValueOnce('started');
    await openTheScreen();
    await fireEvent.press(screen.getByTestId('record-voice'));
    await waitFor(() =>
      expect(screen.getByTestId('record-voice')).toHaveTextContent(/Stop recording/),
    );
    await act(async () => mockRecorder.silent?.());
    expect(await screen.findByTestId('repair-problem')).toHaveTextContent(
      'No sound came from the microphone, so the recording was stopped and nothing was kept. Try again. If it happens again, close the app and open it again.',
    );
    expect(screen.getByTestId('record-voice')).toHaveTextContent('Record a voice note');
    expect(screen.queryByTestId('repair-file')).not.toBeOnTheScreen();
  });
});

describe('M12 review: the voice note button after a start given up on, and VoiceOver', () => {
  it('stays disabled while the start given up on is still settling, then is ready again', async () => {
    mockStart.mockResolvedValueOnce('no_answer');
    await openTheScreen();
    await fireEvent.press(screen.getByTestId('record-voice'));
    await screen.findByTestId('repair-problem');
    await act(async () => mockRecorder.setSettling?.(true));
    expect(screen.getByTestId('record-voice').props.accessibilityState).toMatchObject({
      busy: true,
      disabled: true,
    });
    await fireEvent.press(screen.getByTestId('record-voice'));
    expect(mockStart).toHaveBeenCalledTimes(1);
    // It is not "starting": the problem says why nothing records.
    expect(screen.queryByTestId('voice-starting')).not.toBeOnTheScreen();

    await act(async () => mockRecorder.setSettling?.(false));
    expect(screen.getByTestId('record-voice')).toHaveTextContent('Record a voice note');
    mockStart.mockResolvedValueOnce('started');
    await fireEvent.press(screen.getByTestId('record-voice'));
    await waitFor(() =>
      expect(screen.getByTestId('record-voice')).toHaveTextContent(/Stop recording/),
    );
  });

  it('on iOS, VoiceOver is told the microphone is starting, and why nothing records', async () => {
    const announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockStart.mockResolvedValueOnce('no_answer').mockResolvedValueOnce('started');
    await openTheScreen();
    await fireEvent.press(screen.getByTestId('record-voice'));
    await screen.findByTestId('repair-problem');
    expect(announced.mock.calls.map(([text]) => text)).toEqual([
      'Starting the microphone… Recording begins in a moment.',
      'The microphone did not respond, so nothing is being recorded. Try again. If it happens again, close the app and open it again.',
    ]);

    await fireEvent.press(screen.getByTestId('record-voice'));
    await waitFor(() =>
      expect(screen.getByTestId('record-voice')).toHaveTextContent(/Stop recording/),
    );
    await act(async () => mockRecorder.silent?.());
    expect(announced).toHaveBeenLastCalledWith(
      'No sound came from the microphone, so the recording was stopped and nothing was kept. Try again. If it happens again, close the app and open it again.',
    );
    announced.mockRestore();
  });
});
