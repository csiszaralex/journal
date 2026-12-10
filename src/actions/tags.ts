'use server';

import { logAudit } from '@/db/queries/audit';
import {
  deleteTag,
  getTagsByNames,
  suggestTags,
  TagNameConflictError,
  updateTag,
} from '@/db/queries/tags';
import { getDict } from '@/i18n/request';
import { HEX_COLOR_REGEX } from '@/lib/color';
import { authActionClient } from '@/lib/safe-action';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { TAXONOMY_NAME_MAX_LENGTH } from '@/lib/taxonomy-config';

type UpdateTagResult = { ok: true } | { ok: false; error: string };

export const suggestTagsAction = authActionClient
  .inputSchema(z.object({ prefix: z.string() }))
  .action(async ({ parsedInput }) => suggestTags(parsedInput.prefix, 10));

export const lookupTagsAction = authActionClient
  .inputSchema(z.object({ names: z.string().array() }))
  .action(async ({ parsedInput }) => getTagsByNames(parsedInput.names));

export const updateTagAction = authActionClient
  .inputSchema(
    z.object({
      id: z.string().min(1),
      display_name: z.string().min(1).max(TAXONOMY_NAME_MAX_LENGTH),
      name: z.string().min(1).max(TAXONOMY_NAME_MAX_LENGTH),
      color: z.string().regex(HEX_COLOR_REGEX, 'Invalid hex color'),
    }),
  )
  .action(async ({ parsedInput }): Promise<UpdateTagResult> => {
    try {
      updateTag(parsedInput);
      revalidatePath('/settings/tags');
      revalidatePath('/');
      logAudit('tag.update', { id: parsedInput.id, name: parsedInput.name });
      return { ok: true };
    } catch (err) {
      if (err instanceof TagNameConflictError) {
        const d = await getDict();
        return {
          ok: false,
          error: d.errors.action.nameConflict.tag(err.existingDisplayName),
        };
      }
      throw err;
    }
  });

export const deleteTagAction = authActionClient
  .inputSchema(z.object({ id: z.string().min(1) }))
  .action(async ({ parsedInput }) => {
    deleteTag(parsedInput.id);
    revalidatePath('/settings/tags');
    revalidatePath('/');
    logAudit('tag.delete', { id: parsedInput.id });
    return { ok: true };
  });

