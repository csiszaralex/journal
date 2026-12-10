import { ISO_DAY_PATTERN } from '@/lib/date';
import { z } from 'zod';

// The stored draft shape, shared by every mode — the autosave effect writes exactly
// this and the restore path validates against it. Every field stays optional so
// payloads written by earlier versions of this form still parse; baseVersion in
// particular is only ever written for edit drafts.
export const draftSchema = z.object({
  text: z.string().optional(),
  mood: z.number().nullable().optional(),
  energy: z.number().nullable().optional(),
  tags: z.string().array().optional(),
  emotions: z.string().array().optional(),
  qaPairs: z
    .object({ question: z.string(), answer: z.string() })
    .array()
    .optional(),
  periodStart: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
  entryDate: z
    .string()
    .regex(ISO_DAY_PATTERN)
    .optional(),
  baseVersion: z.number().optional(),
  savedAt: z.number().optional(),
});
export type DraftPayload = z.infer<typeof draftSchema>;
