'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { logAudit } from '@/db/queries/audit';
import { deleteRecording, getRecording } from '@/db/queries/recordings';
import { authActionClient } from '@/lib/safe-action';
import { AUDIO_DIR, removeAudio } from '@/lib/recordings/store';
import { transcribeRecording, type TranscribeOutcome } from '@/lib/recordings/transcribe-recording';

const idSchema = z.object({ id: z.uuid() });

/**
 * Transcribes a kept recording again into its `retranscript`. The outcome goes
 * back as it is, a failure included, so the page can name the reason. The
 * audit line records the id and the outcome, never the text.
 */
export const retranscribeRecordingAction = authActionClient
  .inputSchema(idSchema)
  .action(async ({ parsedInput }): Promise<TranscribeOutcome> => {
    const outcome = await transcribeRecording(parsedInput.id, 'retranscript');
    logAudit('recordings.retranscribe', {
      id: parsedInput.id,
      ...(outcome.ok ? { ok: true } : { ok: false, reason: outcome.reason }),
    });
    if (outcome.ok) revalidatePath('/settings/recordings');
    return outcome;
  });

/**
 * Deletes a recording: the file first, then the row, so a failure in between
 * leaves a row whose player says "audio missing" rather than a file no row
 * names. An unknown id is already deleted: no error and no audit line.
 */
export const deleteRecordingAction = authActionClient.inputSchema(idSchema).action(async ({ parsedInput }) => {
  const rec = getRecording(parsedInput.id);
  if (rec) {
    removeAudio(AUDIO_DIR, rec.id, rec.ext);
    deleteRecording(rec.id);
    logAudit('recordings.delete', { id: rec.id });
  }
  revalidatePath('/settings/recordings');
  return { ok: true };
});
