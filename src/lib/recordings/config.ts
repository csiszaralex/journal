// Limits and kinds for kept dictation audio (the `recordings` table and the
// files next to the database). Kept free of server imports so the browser can
// use it, and imported by the schema with a relative path like the other
// configs there.

import { QA_QUESTION_MAX_LENGTH } from '../ai/question-config';

/** Days a recording and its audio are kept, counted from its created_at. */
export const RECORDING_RETENTION_DAYS = 30;

/** The only extensions an audio file is stored under. */
export const RECORDING_EXTENSIONS = ['webm', 'mp4', 'm4a', 'ogg', 'mp3', 'wav', 'aac', 'flac'] as const;
export type RecordingExt = (typeof RECORDING_EXTENSIONS)[number];

/** The Content-Type a stored file is served with, by its extension: the
 *  browser-supplied `mime` of the upload is kept on the row but never served. */
export const RECORDING_MIME: Record<RecordingExt, string> = {
  webm: 'audio/webm',
  mp4: 'audio/mp4',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

/** A file name's extension, lower-cased, if it is one of RECORDING_EXTENSIONS; otherwise null. */
export function recordingExtension(name: string): RecordingExt | null {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return RECORDING_EXTENSIONS.find((e) => e === ext) ?? null;
}

/** Where the audio came from: dictated in the app or an uploaded file. */
export const RECORDING_SOURCES = ['dictation', 'upload'] as const;
export type RecordingSource = (typeof RECORDING_SOURCES)[number];

/** The longest `field` a recording stores: the same limit as a question's text. */
export const RECORDING_FIELD_MAX_LENGTH = QA_QUESTION_MAX_LENGTH;
