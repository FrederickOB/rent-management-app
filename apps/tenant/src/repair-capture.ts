import { MEDIA_RULES } from '@rent/domain/maintenance';
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { mediaTypeOf, type ChosenMedia } from './repair-rules';

// Photos, videos and voice notes for a repair request on iOS and Android (MI-01; M8 decision 3).
// The camera and the microphone are asked for only when the tenant first uses them, with the
// words in app.json. The web build uses repair-capture.web.ts.

export type Capture =
  | { readonly status: 'chosen'; readonly media: readonly ChosenMedia[] }
  | { readonly status: 'cancelled' }
  /** The phone refused the camera or the microphone. */
  | { readonly status: 'denied' };

export interface VoiceRecorder {
  readonly supported: boolean;
  /** Asking for the microphone and getting it ready: the screen says so (M12 plan 4.10). */
  readonly starting: boolean;
  /**
   * A start given up on (`no_answer`) is still waiting for the microphone: nothing can start until
   * it has finished and been let go, so the button stays disabled meanwhile (M12 review).
   */
  readonly settling: boolean;
  readonly recording: boolean;
  /** How long the recording is so far. */
  readonly seconds: number;
  /**
   * `no_answer`: the microphone did not get ready in time (VOICE_START_MS), as on the M11 iOS
   * simulator, where the button then looked dead. Nothing records.
   */
  start(): Promise<'started' | 'denied' | 'failed' | 'no_answer'>;
  /** Stops, and answers the voice note (null when nothing was recorded). */
  stop(): Promise<ChosenMedia | null>;
}

/** How long the microphone has to get ready once the tenant has allowed it. */
export const VOICE_START_MS = 8_000;
/**
 * How long a recording that has started may stay at 0:00 before the microphone counts as silent
 * (no sound has arrived at all): it is stopped and the tenant is told (`onNoAnswer`).
 */
export const VOICE_SILENT_MS = 5_000;

export const canUseCamera = true;
export const canRecordVoice = true;
/** The web build offers a voice note as a file instead of recording one. */
export const voiceFileInput = false;

const VIDEO_SECONDS = MEDIA_RULES.video.maxSeconds ?? 90;
export const VOICE_SECONDS = MEDIA_RULES.audio.maxSeconds ?? 180;

/**
 * Voice notes the server takes from their first bytes (decision 2): AAC in an M4A file on iOS,
 * and on Android an AAC (ADTS) stream, since Android's MPEG-4 files read as video.
 */
export const VOICE_PRESET: RecordingOptions = {
  ...RecordingPresets.LOW_QUALITY,
  extension: '.m4a',
  android: {
    extension: '.aac',
    outputFormat: 'aac_adts',
    audioEncoder: 'aac',
    sampleRate: 22050,
  },
};
const VOICE_TYPE = Platform.OS === 'android' ? 'audio/aac' : 'audio/mp4';
const VOICE_NAME = Platform.OS === 'android' ? 'voice-note.aac' : 'voice-note.m4a';

const EXTENSIONS: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/3gpp': '3gp',
};

function toMedia(asset: ImagePicker.ImagePickerAsset, index: number): ChosenMedia {
  const video = asset.type === 'video';
  const contentType = mediaTypeOf(asset.mimeType, asset.fileName ?? asset.uri);
  const name =
    asset.fileName ||
    `${video ? 'video' : 'photo'}-${index + 1}.${EXTENSIONS[contentType] ?? (video ? 'mp4' : 'jpg')}`;
  return {
    name,
    contentType,
    // Unknown here: read from the kept file (repair-files.ts).
    sizeBytes: asset.fileSize ?? 0,
    durationSeconds: video && asset.duration ? asset.duration / 1000 : null,
    part: { uri: asset.uri, name, type: contentType },
  };
}

function fromResult(result: ImagePicker.ImagePickerResult, max: number): Capture {
  if (result.canceled) return { status: 'cancelled' };
  return { status: 'chosen', media: (result.assets ?? []).slice(0, max).map(toMedia) };
}

/** What the camera takes: Android's camera opens for one or the other, never both. */
export type CameraKind = 'photo' | 'video';

const CAMERA_MEDIA: Readonly<Record<CameraKind, ImagePicker.MediaType[]>> = {
  photo: ['images'],
  video: ['videos'],
};

/**
 * Takes a photo or records a video with the camera, asking for the camera the first time. The
 * screen offers the two as separate actions (M8 review LT 4): asked for both, Android opens the
 * photo camera only. With no kind, the camera offers both where the phone can (iOS).
 */
export async function takeWithCamera(kind?: CameraKind): Promise<Capture> {
  try {
    let permission = await ImagePicker.getCameraPermissionsAsync();
    if (!permission.granted && permission.canAskAgain)
      permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) return { status: 'denied' };
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: kind ? CAMERA_MEDIA[kind] : ['images', 'videos'],
      quality: 0.7,
      exif: false,
      videoMaxDuration: VIDEO_SECONDS,
      videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium,
    });
    return fromResult(result, 1);
  } catch {
    return { status: 'cancelled' };
  }
}

/** Chooses photos and videos from the phone's library: the system picker, which asks nothing. */
export async function chooseFromLibrary(max: number): Promise<Capture> {
  if (max <= 0) return { status: 'cancelled' };
  try {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.7,
      exif: false,
      allowsMultipleSelection: max > 1,
      selectionLimit: max,
      preferredAssetRepresentationMode:
        ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    return fromResult(result, max);
  } catch {
    return { status: 'cancelled' };
  }
}

/** The web build's voice note file; the phone apps record instead. */
export async function chooseVoiceFile(): Promise<Capture> {
  return { status: 'cancelled' };
}

/** Settles with `fallback` if `work` takes longer than `ms`; the timer never outlives it. */
function within<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/**
 * Records a voice note, asking for the microphone the first time; it stops by itself at the
 * longest a voice note may be (3 minutes), and then hands the note to `onAutoStop` (M8 review
 * LT 5), as `stop()` hands it to whoever stops it. Each note goes to one of them only: a stop
 * that comes while another is under way answers null.
 *
 * M12 plan 4.10: while it starts, `starting` is true, so the screen can say so. A microphone that
 * never gets ready answers `no_answer` after VOICE_START_MS; one that starts but sends no sound
 * for VOICE_SILENT_MS is stopped, its empty note dropped, and `onNoAnswer` is called.
 */
export function useVoiceRecorder(
  onAutoStop?: (note: ChosenMedia | null) => void,
  onNoAnswer?: () => void,
): VoiceRecorder {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const [starting, setStarting] = useState(false);
  const [settling, setSettling] = useState(false);
  /** Numbers each start; a start given up on lets the microphone go only if it is still the last. */
  const attempt = useRef(0);
  const abandoned = useRef<Promise<unknown> | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const stopping = useRef<Promise<ChosenMedia | null> | null>(null);
  const autoStopped = useRef(onAutoStop);
  useEffect(() => {
    autoStopped.current = onAutoStop;
  }, [onAutoStop]);
  const noAnswer = useRef(onNoAnswer);
  useEffect(() => {
    noAnswer.current = onNoAnswer;
  }, [onNoAnswer]);

  const stop = useCallback(async (): Promise<ChosenMedia | null> => {
    if (stopping.current) return stopping.current.then(() => null);
    const run = (async () => {
      const length = recorder.currentTime;
      try {
        await recorder.stop();
      } catch {
        // Already stopped.
      }
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      const uri = recorder.uri;
      if (!uri || !(length > 0)) return null;
      return {
        name: VOICE_NAME,
        contentType: VOICE_TYPE,
        sizeBytes: 0,
        durationSeconds: Math.min(length, VOICE_SECONDS),
        part: { uri, name: VOICE_NAME, type: VOICE_TYPE },
      };
    })();
    stopping.current = run;
    try {
      return await run;
    } finally {
      stopping.current = null;
    }
  }, [recorder]);

  /** Gives the microphone back after a start that was given up on or never sounded. */
  const release = useCallback(async () => {
    try {
      await recorder.stop();
    } catch {
      // Never started.
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, [recorder]);

  const start = useCallback(async () => {
    // A start given up on is still under way: starting again now would race it for the recorder.
    if (abandoned.current) return 'no_answer' as const;
    const mine = (attempt.current += 1);
    setStarting(true);
    try {
      let permission = await getRecordingPermissionsAsync();
      if (!permission.granted && permission.canAskAgain)
        permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) return 'denied' as const;
      // The microphone's part, timed: the permission question above waits for the tenant.
      const preparing = (async () => {
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        return true;
      })();
      const ready = await within(preparing, VOICE_START_MS, false);
      if (!ready) {
        void release();
        // A microphone that gets ready after all is let go then too, never left recording, but
        // only if no later start has begun since; until then nothing else can start.
        setSettling(true);
        const letGo = async () => {
          if (attempt.current === mine) await release();
        };
        abandoned.current = preparing.then(letGo, letGo).finally(() => {
          abandoned.current = null;
          setSettling(false);
        });
        return 'no_answer' as const;
      }
      recorder.record();
      setSeconds(0);
      setRecording(true);
      return 'started' as const;
    } catch {
      return 'failed' as const;
    } finally {
      setStarting(false);
    }
  }, [recorder, release]);

  useEffect(() => {
    if (!recording) return;
    const ticks = { silent: 0 };
    const timer = setInterval(() => {
      const now = recorder.currentTime;
      setSeconds(now);
      if (now > 0) ticks.silent = -Infinity;
      else ticks.silent += 1;
      if (ticks.silent * 250 >= VOICE_SILENT_MS) {
        // Started, but no sound has come: nothing is being recorded.
        ticks.silent = -Infinity;
        setRecording(false);
        void release().then(() => noAnswer.current?.());
        return;
      }
      if (now >= VOICE_SECONDS)
        void stop().then((note) => {
          if (note) autoStopped.current?.(note);
        });
    }, 250);
    return () => clearInterval(timer);
  }, [recording, recorder, stop, release]);

  return { supported: true, starting, settling, recording, seconds, start, stop };
}
