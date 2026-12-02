import { act, renderHook } from '@testing-library/react-native';
import { useVoiceRecorder, VOICE_SILENT_MS, VOICE_START_MS } from '../src/repair-capture';

// M12 plan 4.10 (decision 15): the voice recorder shows that it is starting, and says so plainly
// when the microphone never answers. On the M11 iOS simulator the microphone never got ready and
// the button looked dead. expo-audio is mocked; the hook is real.

jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  UIImagePickerControllerQualityType: { High: 0, Medium: 1, Low: 2 },
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}));
jest.mock('expo-audio', () => {
  const recorder = {
    currentTime: 0,
    uri: null as string | null,
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(),
    stop: jest.fn(async () => undefined),
  };
  return {
    __recorder: recorder,
    getRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
    requestRecordingPermissionsAsync: jest.fn(),
    setAudioModeAsync: jest.fn(async () => undefined),
    useAudioRecorder: jest.fn(() => recorder),
    RecordingPresets: { LOW_QUALITY: { extension: '.m4a', android: {}, ios: {} } },
  };
});

const mockAudio = jest.requireMock('expo-audio') as {
  __recorder: {
    currentTime: number;
    uri: string | null;
    prepareToRecordAsync: jest.Mock;
    record: jest.Mock;
    stop: jest.Mock;
  };
  setAudioModeAsync: jest.Mock;
};
const recorder = mockAudio.__recorder;

beforeEach(() => {
  jest.clearAllMocks();
  recorder.currentTime = 0;
  recorder.uri = null;
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('M12 4.10 MI-01 the voice recorder says it is starting, and when the microphone never answers', () => {
  it('is "starting" while the microphone gets ready, then records', async () => {
    let ready!: () => void;
    recorder.prepareToRecordAsync.mockImplementationOnce(
      () => new Promise<void>((resolve) => (ready = resolve)),
    );
    const { result } = await renderHook(() => useVoiceRecorder());
    expect(result.current.starting).toBe(false);

    let started: Promise<string> = Promise.resolve('');
    await act(async () => {
      started = result.current.start();
    });
    expect(result.current.starting).toBe(true);
    expect(result.current.recording).toBe(false);

    await act(async () => {
      ready();
      await started;
    });
    await expect(started).resolves.toBe('started');
    expect(result.current.starting).toBe(false);
    expect(result.current.recording).toBe(true);
  });

  it('a microphone that never gets ready answers no_answer, records nothing and is let go', async () => {
    recorder.prepareToRecordAsync.mockImplementationOnce(() => new Promise<void>(() => undefined));
    const { result } = await renderHook(() => useVoiceRecorder());
    let started: Promise<string> = Promise.resolve('');
    await act(async () => {
      started = result.current.start();
    });
    expect(result.current.starting).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(VOICE_START_MS - 1);
    });
    expect(result.current.starting).toBe(true);
    await act(async () => {
      jest.advanceTimersByTime(1);
      await started;
    });
    await expect(started).resolves.toBe('no_answer');
    expect(recorder.record).not.toHaveBeenCalled();
    expect(result.current.starting).toBe(false);
    expect(result.current.recording).toBe(false);
    expect(mockAudio.setAudioModeAsync).toHaveBeenLastCalledWith({ allowsRecording: false });
  });

  it('a microphone that gets ready only after the wait is let go then, and never records', async () => {
    let late!: () => void;
    recorder.prepareToRecordAsync.mockImplementationOnce(
      () => new Promise<void>((resolve) => (late = resolve)),
    );
    const { result } = await renderHook(() => useVoiceRecorder());
    let started: Promise<string> = Promise.resolve('');
    await act(async () => {
      started = result.current.start();
    });
    await act(async () => {
      jest.advanceTimersByTime(VOICE_START_MS);
      await started;
    });
    await expect(started).resolves.toBe('no_answer');
    const stops = recorder.stop.mock.calls.length;
    await act(async () => {
      late();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(recorder.record).not.toHaveBeenCalled();
    expect(recorder.stop.mock.calls.length).toBeGreaterThan(stops);
    expect(result.current.recording).toBe(false);
    expect(mockAudio.setAudioModeAsync).toHaveBeenLastCalledWith({ allowsRecording: false });
  });

  it('a late prepare after a retry doesn’t stop the new recording (M12 review)', async () => {
    let late!: () => void;
    recorder.prepareToRecordAsync.mockImplementationOnce(
      () => new Promise<void>((resolve) => (late = resolve)),
    );
    const { result } = await renderHook(() => useVoiceRecorder());
    let first: Promise<string> = Promise.resolve('');
    await act(async () => {
      first = result.current.start();
    });
    await act(async () => {
      jest.advanceTimersByTime(VOICE_START_MS);
      await first;
    });
    await expect(first).resolves.toBe('no_answer');
    expect(result.current.settling).toBe(true);

    // A retry while the first start is still under way starts nothing.
    let retried = '';
    await act(async () => {
      retried = await result.current.start();
    });
    expect(retried).toBe('no_answer');
    expect(recorder.prepareToRecordAsync).toHaveBeenCalledTimes(1);

    // The first start's microphone gets ready after all: it is let go, and starting is possible.
    await act(async () => {
      late();
      await Promise.resolve();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.settling).toBe(false);
    const stops = recorder.stop.mock.calls.length;

    // The retry records, and nothing from the first start stops it, however long it runs.
    let second = '';
    await act(async () => {
      second = await result.current.start();
    });
    expect(second).toBe('started');
    recorder.currentTime = 1.5;
    await act(async () => {
      jest.advanceTimersByTime(60_000);
    });
    expect(result.current.recording).toBe(true);
    expect(recorder.stop).toHaveBeenCalledTimes(stops);
  });

  it('the time the tenant takes to answer the permission question is not counted', async () => {
    const audio = jest.requireMock('expo-audio') as {
      getRecordingPermissionsAsync: jest.Mock;
      requestRecordingPermissionsAsync: jest.Mock;
    };
    audio.getRecordingPermissionsAsync.mockResolvedValueOnce({ granted: false, canAskAgain: true });
    let answer!: (value: { granted: boolean }) => void;
    audio.requestRecordingPermissionsAsync.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );
    const { result } = await renderHook(() => useVoiceRecorder());
    let started: Promise<string> = Promise.resolve('');
    await act(async () => {
      started = result.current.start();
    });
    await act(async () => {
      jest.advanceTimersByTime(VOICE_START_MS * 3);
    });
    await act(async () => {
      answer({ granted: true });
      await started;
    });
    await expect(started).resolves.toBe('started');
  });

  it('a recording that starts but never gets a sound stops itself and says so', async () => {
    const noAnswer = jest.fn();
    const autoStop = jest.fn();
    const { result } = await renderHook(() => useVoiceRecorder(autoStop, noAnswer));
    await act(async () => {
      await result.current.start();
    });
    expect(result.current.recording).toBe(true);

    await act(async () => {
      jest.advanceTimersByTime(VOICE_SILENT_MS - 250);
    });
    expect(noAnswer).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(250);
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current.recording).toBe(false);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(noAnswer).toHaveBeenCalledTimes(1);
    // No empty voice note is handed on.
    expect(autoStop).not.toHaveBeenCalled();
  });

  it('a recording whose time runs is never taken for a silent microphone', async () => {
    const noAnswer = jest.fn();
    const { result } = await renderHook(() => useVoiceRecorder(undefined, noAnswer));
    await act(async () => {
      await result.current.start();
    });
    recorder.currentTime = 0.3;
    await act(async () => {
      jest.advanceTimersByTime(VOICE_SILENT_MS * 4);
    });
    expect(noAnswer).not.toHaveBeenCalled();
    expect(result.current.recording).toBe(true);
    expect(recorder.stop).not.toHaveBeenCalled();
  });
});
