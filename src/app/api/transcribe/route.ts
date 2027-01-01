export const dynamic = 'force-dynamic';

import { getRecording, insertRecording } from '@/db/queries/recordings';
import type { Dictionary } from '@/i18n/dictionary';
import { getDict } from '@/i18n/request';
import { transcribeLogged } from '@/lib/ai-log/logged';
import { withSession } from '@/lib/api-route';
import { isISODay } from '@/lib/date';
import { DICTATION_LANGUAGE, MAX_UPLOAD_BYTES } from '@/lib/dictation/config';
import { limitDictation } from '@/lib/rate-limit';
import { RECORDING_EXTENSIONS, RECORDING_FIELD_MAX_LENGTH, RECORDING_SOURCES } from '@/lib/recordings/config';
import { AUDIO_DIR, writeAudio } from '@/lib/recordings/store';
import { transcribeRecording } from '@/lib/recordings/transcribe-recording';
import { NextResponse } from 'next/server';
import { z } from 'zod';

/**
 * What a multipart body adds to the file inside it (boundaries, part headers
 * and the other fields), so a Content-Length slightly over MAX_UPLOAD_BYTES can
 * still hold a file that is within it.
 */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

/** The fields a `mode=final` post names its recording with. */
const finalFieldsSchema = z.object({
  recordingId: z.uuid(),
  journalDate: z.string().refine((v) => isISODay(v)),
  field: z.string().min(1).max(RECORDING_FIELD_MAX_LENGTH),
  source: z.enum(RECORDING_SOURCES),
});

/** The stored extension: the uploaded file name's, lower-cased, if it is one
 *  of RECORDING_EXTENSIONS; otherwise null. */
function extensionOf(name: string): (typeof RECORDING_EXTENSIONS)[number] | null {
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = name.slice(dot + 1).toLowerCase();
  return RECORDING_EXTENSIONS.find((e) => e === ext) ?? null;
}

/** A failed transcription's answer: the status and message each reason has
 *  always had, plus `extra` in the body. */
function failed(
  d: Dictionary,
  reason: 'not-configured' | 'quota' | 'failed',
  extra: Record<string, unknown> = {},
) {
  const failure = {
    'not-configured': { message: d.errors.api.dictationNotConfigured, status: 503 },
    quota: { message: d.errors.api.dictationQuota, status: 503 },
    failed: { message: d.errors.api.dictationFailed, status: 502 },
  }[reason];
  return NextResponse.json({ error: failure.message, ...extra }, { status: failure.status });
}

/**
 * A session check for the recorder: 204 when signed in, 401 (from
 * withSession) when not. The browser asks before opening the microphone, so it
 * never records something that could only be lost to a sign-in. No throttle:
 * it costs no transcription.
 */
export const GET = withSession(async () => new Response(null, { status: 204 }));

export const POST = withSession(
  async (req) => {
    const d = await getDict();
    const invalid = () => NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });

    // No call is made, so there is nothing for the AI log.
    const tooLarge = () => NextResponse.json({ error: d.errors.api.dictationTooLarge }, { status: 413 });

    // Refuse by the declared length before reading the body; the file's own
    // size is checked below too, since Content-Length can be absent.
    const declared = Number(req.headers.get('content-length'));
    if (declared > MAX_UPLOAD_BYTES + MULTIPART_OVERHEAD_BYTES) return tooLarge();

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return invalid();
    }
    const file = form.get('file');
    const mode = form.get('mode');

    if (mode === 'preview') {
      if (!(file instanceof File)) return invalid();
      if (file.size > MAX_UPLOAD_BYTES) return tooLarge();
      const result = await transcribeLogged('dictation-preview', file, file.name || 'recording.webm', DICTATION_LANGUAGE);
      if (!result.ok) return failed(d, result.reason);
      return NextResponse.json({ text: result.text, corrected: false });
    }
    if (mode !== 'final') return invalid();

    const fields = finalFieldsSchema.safeParse({
      recordingId: form.get('recordingId'),
      journalDate: form.get('journalDate'),
      field: form.get('field'),
      source: form.get('source'),
    });
    if (!fields.success) return invalid();
    if (file !== null && !(file instanceof File)) return invalid();
    const { recordingId, journalDate, field, source } = fields.data;

    // The audio is kept before it is sent anywhere, so a failed transcription
    // can be retried from it. A row that already exists keeps its file: a
    // file in this body is then ignored. The file is written before the row,
    // since a row without a file is worse than a file without a row (which
    // purgeRecordings removes).
    if (!getRecording(recordingId) && file) {
      if (file.size > MAX_UPLOAD_BYTES) return tooLarge();
      const ext = extensionOf(file.name);
      if (!ext) return invalid();
      writeAudio(AUDIO_DIR, recordingId, ext, new Uint8Array(await file.arrayBuffer()));
      insertRecording({
        id: recordingId,
        created_at: Date.now(),
        journal_date: journalDate,
        field,
        source,
        mime: file.type || 'application/octet-stream',
        ext,
        bytes: file.size,
      });
    }

    const outcome = await transcribeRecording(recordingId, 'transcript');
    if (!outcome.ok) {
      if (outcome.reason === 'missing') {
        return NextResponse.json({ error: d.errors.api.recordingMissing, missing: true }, { status: 404 });
      }
      return failed(d, outcome.reason, { recordingId });
    }
    return NextResponse.json({ text: outcome.text, corrected: outcome.corrected, recordingId });
  },
  { multipart: true, limit: limitDictation, limitMessage: (d) => d.errors.api.tooFast },
);
