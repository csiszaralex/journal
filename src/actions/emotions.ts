'use server';

import { logAudit } from '@/db/queries/audit';
import {
  deleteEmotion,
  EmotionNameConflictError,
  getEmotionsByNames,
  suggestEmotions,
  updateEmotion,
} from '@/db/queries/emotions';
import { getDict } from '@/i18n/request';
import { HEX_COLOR_REGEX } from '@/lib/color';
import { authActionClient } from '@/lib/safe-action';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { TAXONOMY_NAME_MAX_LENGTH } from '@/lib/taxonomy-config';

type UpdateEmotionResult = { ok: true } | { ok: false; error: string };

export const suggestEmotionsAction = authActionClient
  .inputSchema(z.object({ prefix: z.string() }))
  .action(async ({ parsedInput }) => suggestEmotions(parsedInput.prefix, 10));

export const lookupEmotionsAction = authActionClient
  .inputSchema(z.object({ names: z.string().array() }))
  .action(async ({ parsedInput }) => getEmotionsByNames(parsedInput.names));

export const updateEmotionAction = authActionClient
  .inputSchema(
    z.object({
      id: z.string().min(1),
      display_name: z.string().min(1).max(TAXONOMY_NAME_MAX_LENGTH),
      name: z.string().min(1).max(TAXONOMY_NAME_MAX_LENGTH),
      color: z.string().regex(HEX_COLOR_REGEX, 'Invalid hex color'),
      emoji: z.string().max(16).nullable(),
    }),
  )
  .action(async ({ parsedInput }): Promise<UpdateEmotionResult> => {
    try {
      updateEmotion(parsedInput);
      revalidatePath('/settings/tags');
      revalidatePath('/');
      logAudit('emotion.update', { id: parsedInput.id, name: parsedInput.name });
      return { ok: true };
    } catch (err) {
      if (err instanceof EmotionNameConflictError) {
        const d = await getDict();
        return {
          ok: false,
          error: d.errors.action.nameConflict.emotion(err.existingDisplayName),
        };
      }
      throw err;
    }
  });

export const deleteEmotionAction = authActionClient
  .inputSchema(z.object({ id: z.string().min(1) }))
  .action(async ({ parsedInput }) => {
    deleteEmotion(parsedInput.id);
    revalidatePath('/settings/tags');
    revalidatePath('/');
    logAudit('emotion.delete', { id: parsedInput.id });
    return { ok: true };
  });

