'use client';

// Records from the microphone in the browser, or takes an uploaded audio
// file, and turns it into text through POST /api/transcribe. One getUserMedia
// stream feeds a full-length recorder (the final text) and, when the preview
// is on, a chunk recorder that is restarted at every pause the detector finds
// (the faint text shown while speaking).

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Dictionary } from '@/i18n/dictionary';
import { useI18n } from '@/i18n/provider';
import {
  AUDIO_BITS_PER_SECOND,
  FINAL_POST_TIMEOUT_MS,
  MAX_UPLOAD_BYTES,
  STOP_TAIL_MS,
} from '@/lib/dictation/config';
import { finalPostBody } from '@/lib/dictation/final-post';
import { normalizeLevel, smoothLevel } from '@/lib/dictation/level';
import { createPauseDetector, type PauseDetector } from '@/lib/dictation/pauses';
import { recordingLimitMs } from '@/lib/dictation/recording-limit';
import { readDurationMs, UPLOAD_LIMITS, uploadRefusal, type UploadRefusal } from '@/lib/dictation/upload';
import { recordingExtension, type RecordingSource } from '@/lib/recordings/config';

export type DictationState = 'idle' | 'recording' | 'transcribing' | 'failed';

export interface UseDictationOptions {
  preview: boolean;
  onFinal: (text: string, corrected: boolean) => void;
  /**
   * The smoothed input level, 0..1, about every TICK_MS while recording and
   * a final 0 when the recording ends. A callback and not state on purpose:
   * a state update at that rate would re-render the whole field.
   */
  onLevel?: (level: number) => void;
  /**
   * What the final post names the recording with: its journal day and the
   * field it was dictated into. Read when each post is made.
   */
  recording: { journalDate: string; field: string };
}

export interface UseDictation {
  state: DictationState;
  /** Time since the recording started, in whole seconds (updates once a second). */
  elapsedMs: number;
  previewText: string;
  error: string | null;
  start(): Promise<void>;
  stop(): void;
  retry(): void;
  /** Drops a recording kept after a failed post, so a new one can start. */
  dismiss(): void;
  /**
   * Transcribes an audio file like a finished recording (source 'upload').
   * Resolves once the post has started (state transcribing) or the file was
   * ignored (another dictation runs) with null, or with the message naming
   * the limit when uploadRefusal refuses it. The refusal is returned rather
   * than set as `error`: the same refusal twice would leave `error` unchanged,
   * and the caller would not show it again.
   */
  upload(file: File): Promise<string | null>;
  supported: boolean;
}

/** How often the input level is sampled, fed to the pause detector and reported to onLevel. */
const TICK_MS = 50;

/** The session check gives up after this long, and a timeout counts as signed in (see signedOut). */
const SESSION_CHECK_TIMEOUT_MS = 3_000;

/** In order of preference; the upload's filename extension follows the chosen type. */
const MIME_TYPES = [
  { type: 'audio/webm;codecs=opus', ext: 'webm' },
  { type: 'audio/mp4', ext: 'mp4' },
] as const;

interface Format {
  /** Undefined lets the browser pick its default. */
  type: string | undefined;
  ext: string;
}

function pickFormat(): Format {
  const found = MIME_TYPES.find((m) => MediaRecorder.isTypeSupported(m.type));
  // Neither is supported: let the browser choose, and guess the extension from
  // what it reports once recording (see extensionOf).
  return found ? { type: found.type, ext: found.ext } : { type: undefined, ext: 'webm' };
}

function extensionOf(mimeType: string, fallback: string): string {
  if (mimeType.includes('mp4')) return 'mp4';
  if (mimeType.includes('ogg')) return 'ogg';
  if (mimeType.includes('webm')) return 'webm';
  return fallback;
}

function isSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function'
  );
}

function recorderOptions(format: Format): MediaRecorderOptions {
  return {
    ...(format.type ? { mimeType: format.type } : {}),
    audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
  };
}

const noSubscription = () => () => {};

function refusalMessage(refusal: UploadRefusal, dict: Dictionary['dictation']): string {
  switch (refusal) {
    case 'too-long':
      return dict.uploadTooLong(UPLOAD_LIMITS.minutes);
    case 'too-large':
      return dict.uploadTooLarge(UPLOAD_LIMITS.megabytes);
    case 'bad-type':
      return dict.uploadBadType(UPLOAD_LIMITS.extensions);
  }
}

/**
 * The hook instance that is recording (or asking for the microphone, or
 * reading a picked file's length), across every dictated field on the page.
 * One recording at a time: another field's start() or upload() is a no-op
 * until this one has released it.
 */
let activeOwner: object | null = null;

/**
 * Whether the session is still valid, asked before the microphone opens so a
 * recording is never made that could only be lost: the blob lives in memory,
 * and signing in again navigates away from it. GET /api/transcribe is a
 * session check that answers 204 or 401. Not /api/auth/session: that Auth.js
 * endpoint re-sets the session cookie with a fresh Max-Age, which would turn
 * the cookie's fixed lifetime (SESSION_COOKIE_MAX_AGE_S in src/lib/auth.ts)
 * into a rolling one. Anything but a 401 (offline and a timeout included)
 * counts as signed in: the final post reports a real problem anyway.
 */
async function signedOut(): Promise<boolean> {
  try {
    const res = await fetch('/api/transcribe', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(SESSION_CHECK_TIMEOUT_MS),
    });
    return res.status === 401;
  } catch {
    return false;
  }
}

/**
 * Asks the screen to stay on: a phone that locks its screen sends the page to
 * the background, and the OS then mutes or ends the microphone. Feature
 * detected; a refusal (no support, low battery, a hidden page) costs only that.
 */
async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  if (!('wakeLock' in navigator)) return null;
  try {
    return await navigator.wakeLock.request('screen');
  } catch {
    return null;
  }
}

/** RMS of the analyser's time-domain samples, in dBFS (-Infinity for pure silence). */
function levelDbfs(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  let sum = 0;
  for (const s of samples) sum += s * s;
  return 20 * Math.log10(Math.sqrt(sum / samples.length));
}

type PostResult =
  | { ok: true; text: string; corrected: boolean }
  /** `missing`: the route keeps no audio under the id (a post without the file, see retry). */
  | { ok: false; status: number; error: string | null; missing: boolean }
  | { ok: false; status: 0; error: null; network: true };

/** A preview chunk's body: the audio and the mode, nothing kept on the server. */
function previewPostBody(blob: Blob, ext: string): FormData {
  const body = new FormData();
  body.append('file', blob, `recording.${ext}`);
  body.append('mode', 'preview');
  return body;
}

async function postAudio(body: FormData, mode: 'preview' | 'final'): Promise<PostResult> {
  // Only the final post has a deadline: past it the recording is kept for
  // retry. A preview answer that never comes costs nothing.
  const signal = mode === 'final' ? AbortSignal.timeout(FINAL_POST_TIMEOUT_MS) : undefined;
  let res: Response;
  let json: unknown;
  try {
    res = await fetch('/api/transcribe', { method: 'POST', body, signal });
    json = await res.json().catch((err: unknown) => {
      // A deadline that fires while the body is read is a failed post, not an empty answer.
      if (signal?.aborted) throw err;
      return null;
    });
  } catch {
    // A timeout too: the same path as a lost connection.
    return { ok: false, status: 0, error: null, network: true };
  }
  const obj = (typeof json === 'object' && json !== null ? json : {}) as Record<string, unknown>;
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: typeof obj.error === 'string' ? obj.error : null,
      missing: res.status === 404 && obj.missing === true,
    };
  }
  return {
    ok: true,
    text: typeof obj.text === 'string' ? obj.text : '',
    corrected: obj.corrected === true,
  };
}

/**
 * A finished recording on its way to the route, kept after a failed post so
 * retry() can send it again under the same id.
 */
interface PendingRecording {
  blob: Blob;
  ext: string;
  /** Made once per recording; the route keeps the audio under it. */
  id: string;
  source: RecordingSource;
}

/** Everything that lives only while one recording runs. */
interface Session {
  stream: MediaStream;
  full: MediaRecorder;
  /** The running preview chunk, or null when the preview is off. */
  chunk: { recorder: MediaRecorder; discard: boolean } | null;
  audio: AudioContext | null;
  interval: ReturnType<typeof setInterval>;
  /** The pending end of the stop tail; set from the user's stop tap until the full recorder stops. */
  tail: ReturnType<typeof setTimeout> | undefined;
  /** Set when the full recording must not be posted (unmount, recorder error). */
  discard: boolean;
  /** The screen wake lock while it is held; the browser drops it when the page is hidden. */
  wakeLock: WakeLockSentinel | null;
  /** Asks for the wake lock again when the page is shown again. */
  onVisibility: () => void;
  /** Set by release(): a wake lock granted after that is let go at once. */
  released: boolean;
}

export function useDictation({ preview, onFinal, onLevel, recording }: UseDictationOptions): UseDictation {
  const d = useI18n();
  const supported = useSyncExternalStore(noSubscription, isSupported, () => false);

  const [state, setState] = useState<DictationState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [previewText, setPreviewText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef<Session | null>(null);
  const startingRef = useRef(false);
  /** True while a final post is on its way; no new recording starts meanwhile. */
  const sendingRef = useRef(false);
  const mountedRef = useRef(false);
  /** The last final recording, kept after a failed post so retry() can resend it. */
  const pendingRef = useRef<PendingRecording | null>(null);
  /** Preview texts by chunk number, so a slow earlier answer fills its own slot. */
  const chunkTextsRef = useRef<string[]>([]);
  /** Bumped per recording and on final success; a preview answer from another generation is dropped. */
  const generationRef = useRef(0);

  // The latest callbacks, recording names and dictionary, for answers that arrive after a re-render.
  const onFinalRef = useRef(onFinal);
  const onLevelRef = useRef(onLevel);
  const recordingRef = useRef(recording);
  const dRef = useRef(d);
  useEffect(() => {
    onFinalRef.current = onFinal;
    onLevelRef.current = onLevel;
    recordingRef.current = recording;
    dRef.current = d;
  });

  /** This hook's identity for the one-recording-at-a-time guard (activeOwner). */
  const ownerRef = useRef<object>({});

  const releaseOwner = useCallback(() => {
    if (activeOwner === ownerRef.current) activeOwner = null;
  }, []);

  /** Stops the interval, the tracks, the level meter and the wake lock. Recorders are stopped by the caller. */
  const release = useCallback(
    (session: Session) => {
      session.released = true;
      document.removeEventListener('visibilitychange', session.onVisibility);
      void session.wakeLock?.release().catch(() => {});
      session.wakeLock = null;
      clearInterval(session.interval);
      clearTimeout(session.tail);
      session.tail = undefined;
      onLevelRef.current?.(0);
      for (const track of session.stream.getTracks()) track.stop();
      void session.audio?.close().catch(() => {});
      if (sessionRef.current === session) sessionRef.current = null;
      releaseOwner();
    },
    [releaseOwner],
  );

  /**
   * Posts a finished recording. A new one goes with its audio; a retry goes
   * without it first (the route already keeps it when the earlier post got that
   * far) and once more with it when the route answers that it keeps none.
   */
  const sendFinal = useCallback(async (pending: PendingRecording, retrying: boolean) => {
    const { blob, ext, source } = pending;
    setError(null);
    // A recording the route would refuse every time (413 over the limit, an
    // empty one Scribe cannot read) is not kept for a retry that cannot work:
    // back to idle with the reason, without the upload.
    const unsendable =
      blob.size === 0
        ? dRef.current.dictation.nothingHeard
        : blob.size > MAX_UPLOAD_BYTES
          ? dRef.current.errors.api.dictationTooLarge
          : null;
    if (unsendable) {
      pendingRef.current = null;
      generationRef.current += 1;
      chunkTextsRef.current = [];
      setPreviewText('');
      setState('idle');
      setError(unsendable);
      return;
    }
    pendingRef.current = pending;
    setState('transcribing');
    sendingRef.current = true;
    const post = (withFile: boolean) =>
      postAudio(
        finalPostBody({
          id: pending.id,
          ...recordingRef.current,
          source: pending.source,
          file: withFile ? { blob, name: `${source === 'upload' ? 'upload' : 'recording'}.${ext}` } : undefined,
        }),
        'final',
      );
    let result = await post(!retrying);
    if (retrying && !result.ok && !('network' in result) && result.missing && mountedRef.current) {
      result = await post(true);
    }
    sendingRef.current = false;
    if (!mountedRef.current) return;
    const dict = dRef.current;

    if (!result.ok) {
      setState('failed');
      if ('network' in result) setError(dict.common.networkError);
      else if (result.status === 401) setError(dict.dictation.signInAgain);
      else setError(result.error ?? dict.errors.api.dictationFailed);
      return;
    }

    pendingRef.current = null;
    generationRef.current += 1;
    chunkTextsRef.current = [];
    setPreviewText('');
    setState('idle');
    const text = result.text.trim();
    if (text === '') {
      setError(dict.dictation.nothingHeard);
      return;
    }
    onFinalRef.current(text, result.corrected);
  }, []);

  const postChunk = useCallback((blob: Blob, ext: string, index: number, generation: number) => {
    // Silent on failure: the preview is only feedback, the final post is what counts.
    void postAudio(previewPostBody(blob, ext), 'preview').then((result) => {
      if (!mountedRef.current || generation !== generationRef.current || !result.ok) return;
      const texts = chunkTextsRef.current;
      texts[index] = result.text.trim();
      setPreviewText(texts.filter(Boolean).join(' '));
    });
  }, []);

  /**
   * A new MediaRecorder per chunk: each one starts with its own container
   * header, so every chunk is a standalone playable file (timeslice fragments
   * would not be), and a stopped chunk's late events cannot mix into the next.
   */
  const startChunk = useCallback(
    (stream: MediaStream, format: Format, generation: number): NonNullable<Session['chunk']> => {
      const recorder = new MediaRecorder(stream, recorderOptions(format));
      const chunk = { recorder, discard: false };
      const parts: Blob[] = [];
      const index = chunkTextsRef.current.length;
      chunkTextsRef.current.length = index + 1;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) parts.push(e.data);
      };
      recorder.onstop = () => {
        if (chunk.discard || parts.length === 0) return;
        const type = recorder.mimeType || format.type;
        postChunk(new Blob(parts, { type }), extensionOf(type ?? '', format.ext), index, generation);
      };
      recorder.start();
      return chunk;
    },
    [postChunk],
  );

  /** Stops the preview chunk without posting it: the final text covers that stretch. */
  const discardChunk = useCallback((session: Session) => {
    if (!session.chunk) return;
    session.chunk.discard = true;
    if (session.chunk.recorder.state === 'recording') session.chunk.recorder.stop();
    session.chunk = null;
  }, []);

  /** Holds the screen on for the session; a lock that arrives after release() is let go. */
  const holdScreen = useCallback((session: Session) => {
    void requestWakeLock().then((lock) => {
      if (!lock) return;
      if (session.released) {
        void lock.release().catch(() => {});
        return;
      }
      void session.wakeLock?.release().catch(() => {});
      session.wakeLock = lock;
    });
  }, []);

  /** Stops the full recorder at once (no tail). Its onstop posts the recording and releases the rest. */
  const stopNow = useCallback(
    (session: Session) => {
      clearTimeout(session.tail);
      session.tail = undefined;
      discardChunk(session);
      if (session.full.state !== 'inactive') session.full.stop();
    },
    [discardChunk],
  );

  /** The user's stop: the full recorder runs STOP_TAIL_MS more, the UI shows transcribing from the tap. */
  const stop = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.full.state === 'inactive' || session.tail !== undefined) return;
    discardChunk(session);
    setState('transcribing');
    session.tail = setTimeout(() => stopNow(session), STOP_TAIL_MS);
  }, [discardChunk, stopNow]);

  const start = useCallback(async () => {
    if (!isSupported() || startingRef.current || sendingRef.current || sessionRef.current) return;
    // A kept recording is retried or dismissed first; the button disables the mic meanwhile.
    if (pendingRef.current) return;
    if (activeOwner !== null && activeOwner !== ownerRef.current) return;
    activeOwner = ownerRef.current;
    startingRef.current = true;
    setError(null);

    // The level meter's context is made here, before the first await, while
    // the tap's user activation still holds: iOS Safari starts a context made
    // later suspended and refuses resume() outside a gesture, so the analyser
    // would read silence and the preview would never cut. The microphone
    // source is connected after getUserMedia. The context is made with the
    // preview off too: the waveform needs it. Without a preview its failure
    // costs only the waveform; with one, the preview cannot work, so it is a
    // failed start.
    let audio: AudioContext | null = null;
    try {
      audio = new AudioContext();
      void audio.resume().catch(() => {});
    } catch {
      if (preview) {
        startingRef.current = false;
        releaseOwner();
        setError(dRef.current.dictation.startFailed);
        return;
      }
    }

    /** Every exit before recording starts: frees the guard and the audio context. */
    const abandon = (message: string | null) => {
      startingRef.current = false;
      void audio?.close().catch(() => {});
      releaseOwner();
      if (mountedRef.current && message) setError(message);
    };

    if (await signedOut()) {
      abandon(dRef.current.dictation.signInAgain);
      return;
    }
    if (!mountedRef.current) {
      abandon(null);
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      const dict = dRef.current.dictation;
      abandon(
        name === 'NotAllowedError' || name === 'SecurityError'
          ? dict.permissionDenied
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? dict.noMicrophone
            : name === 'NotReadableError'
              ? dict.micBusy
              : dict.startFailed,
      );
      return;
    }
    if (!mountedRef.current) {
      for (const track of stream.getTracks()) track.stop();
      abandon(null);
      return;
    }

    let interval: ReturnType<typeof setInterval> | undefined;
    try {
      generationRef.current += 1;
      const generation = generationRef.current;
      chunkTextsRef.current = [];
      setPreviewText('');

      const format = pickFormat();
      const full = new MediaRecorder(stream, recorderOptions(format));
      // The bitrate the browser reports it will use, which may not be the one asked for.
      const limitMs = recordingLimitMs(full.audioBitsPerSecond);
      const parts: Blob[] = [];

      let analyser: AnalyserNode | null = null;
      let detector: PauseDetector | null = null;
      if (audio) {
        // Fallback: the resume() at the top may not have taken yet.
        if (audio.state === 'suspended') void audio.resume().catch(() => {});
        analyser = audio.createAnalyser();
        analyser.fftSize = 2048;
        audio.createMediaStreamSource(stream).connect(analyser);
        if (preview) detector = createPauseDetector();
      }
      const samples = analyser ? new Float32Array(analyser.fftSize) : null;

      let level = 0;
      const startedAt = performance.now();
      interval = setInterval(() => {
        const elapsed = performance.now() - startedAt;
        setElapsedMs(Math.floor(elapsed / 1000) * 1000);
        if (elapsed >= limitMs) {
          stopNow(session);
          return;
        }
        if (!analyser || !samples) return;
        const dbfs = levelDbfs(analyser, samples);
        level = smoothLevel(level, normalizeLevel(dbfs));
        // No waveform during the stop tail: the state is already transcribing.
        if (session.tail === undefined) onLevelRef.current?.(level);
        if (detector && session.chunk && detector.feed(elapsed, dbfs)) {
          session.chunk.recorder.stop();
          session.chunk = startChunk(stream, format, generation);
        }
      }, TICK_MS);
      const session: Session = {
        stream,
        full,
        chunk: null,
        audio,
        interval,
        tail: undefined,
        discard: false,
        wakeLock: null,
        onVisibility: () => {
          if (document.visibilityState === 'visible') holdScreen(session);
        },
        released: false,
      };
      // A track the OS mutes or ends (screen lock, a call, the mic unplugged)
      // stops the recording at once, so what was said up to then is posted
      // instead of the recorder running on in silence.
      for (const track of stream.getAudioTracks()) {
        track.onended = () => stopNow(session);
        track.onmute = () => stopNow(session);
      }

      full.ondataavailable = (e) => {
        if (e.data.size > 0) parts.push(e.data);
      };
      full.onerror = () => {
        session.discard = true;
        if (session.chunk) session.chunk.discard = true;
        if (session.chunk?.recorder.state === 'recording') session.chunk.recorder.stop();
        release(session);
        if (!mountedRef.current) return;
        setState('idle');
        setError(dRef.current.errors.api.dictationFailed);
      };
      // Runs on stop(), on the time limit and when the microphone goes away.
      full.onstop = () => {
        if (session.chunk?.recorder.state === 'recording') {
          session.chunk.discard = true;
          session.chunk.recorder.stop();
        }
        release(session);
        if (session.discard || !mountedRef.current) return;
        const type = full.mimeType || format.type;
        void sendFinal(
          {
            blob: new Blob(parts, { type }),
            ext: extensionOf(type ?? '', format.ext),
            id: crypto.randomUUID(),
            source: 'dictation',
          },
          false,
        );
      };

      sessionRef.current = session;
      document.addEventListener('visibilitychange', session.onVisibility);
      holdScreen(session);
      full.start();
      if (preview) session.chunk = startChunk(stream, format, generation);
    } catch {
      // A recorder or audio node refused to start: leave no microphone live.
      const session = sessionRef.current;
      if (session) {
        session.discard = true;
        if (session.chunk) session.chunk.discard = true;
        if (session.chunk?.recorder.state === 'recording') session.chunk.recorder.stop();
        if (session.full.state !== 'inactive') session.full.stop();
        // The wake lock and the visibility listener: a full recorder that
        // never started has no onstop to release them.
        release(session);
      }
      clearInterval(interval);
      for (const track of stream.getTracks()) track.stop();
      sessionRef.current = null;
      // Closes the audio context too.
      abandon(dRef.current.dictation.startFailed);
      return;
    }
    startingRef.current = false;
    setElapsedMs(0);
    setState('recording');
  }, [holdScreen, preview, release, releaseOwner, sendFinal, startChunk, stopNow]);

  const retry = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending || sendingRef.current || sessionRef.current) return;
    void sendFinal(pending, true);
  }, [sendFinal]);

  const upload = useCallback(
    async (file: File): Promise<string | null> => {
      // The same guards as start(): one dictation or upload at a time per page.
      if (startingRef.current || sendingRef.current || sessionRef.current || pendingRef.current) return null;
      if (activeOwner !== null && activeOwner !== ownerRef.current) return null;
      setError(null);
      // The name and size first: a file refused by them is not read at all.
      const quick = uploadRefusal(file, null);
      const ext = recordingExtension(file.name);
      if (quick || !ext) return refusalMessage(quick ?? 'bad-type', dRef.current.dictation);
      // Held while the length is read, so no recording starts meanwhile.
      activeOwner = ownerRef.current;
      startingRef.current = true;
      const refusal = uploadRefusal(file, await readDurationMs(file));
      startingRef.current = false;
      releaseOwner();
      if (!mountedRef.current) return null;
      if (refusal) return refusalMessage(refusal, dRef.current.dictation);
      generationRef.current += 1;
      chunkTextsRef.current = [];
      setPreviewText('');
      void sendFinal({ blob: file, ext, id: crypto.randomUUID(), source: 'upload' }, false);
      return null;
    },
    [releaseOwner, sendFinal],
  );

  const dismiss = useCallback(() => {
    if (!pendingRef.current || sendingRef.current) return;
    pendingRef.current = null;
    generationRef.current += 1;
    chunkTextsRef.current = [];
    setPreviewText('');
    setError(null);
    setState('idle');
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const session = sessionRef.current;
      if (!session) return;
      session.discard = true;
      if (session.chunk) session.chunk.discard = true;
      if (session.chunk?.recorder.state === 'recording') session.chunk.recorder.stop();
      if (session.full.state !== 'inactive') session.full.stop();
      release(session);
    };
  }, [release]);

  return { state, elapsedMs, previewText, error, start, stop, retry, dismiss, upload, supported };
}
