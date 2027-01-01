// The body of a `mode=final` post to POST /api/transcribe: the recording's id,
// day, field and source (finalFieldsSchema in the route), and the audio when it
// is sent. Without the file the route transcribes the audio it already keeps
// under that id.

import { RECORDING_FIELD_MAX_LENGTH, type RecordingSource } from '@/lib/recordings/config';

export interface FinalPost {
  id: string;
  /** The journal day the recording belongs to, yyyy-MM-dd. */
  journalDate: string;
  /** Which field it was dictated into: 'text' for the main one, the question for an answer. */
  field: string;
  source: RecordingSource;
  file?: { blob: Blob; name: string };
}

export function finalPostBody(p: FinalPost): FormData {
  const body = new FormData();
  body.append('mode', 'final');
  body.append('recordingId', p.id);
  body.append('journalDate', p.journalDate);
  body.append('field', p.field);
  body.append('source', p.source);
  if (p.file) body.append('file', p.file.blob, p.file.name);
  return body;
}

/** A field label the route accepts: cut to RECORDING_FIELD_MAX_LENGTH. */
export function recordingFieldLabel(label: string): string {
  return label.slice(0, RECORDING_FIELD_MAX_LENGTH);
}
