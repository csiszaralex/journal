'use server';

import { logAudit } from '@/db/queries/audit';
import {
  deleteProfileQaItem,
  insertProfileQaItems,
  listProfileQa,
  setProfileBio,
  updateProfileQaAnswer,
} from '@/db/queries/profile';
import { authActionClient } from '@/lib/safe-action';
import {
  PROFILE_ANSWER_MAX_LENGTH,
  PROFILE_BIO_MAX_LENGTH,
  PROFILE_QUESTION_MAX_LENGTH,
  PROFILE_QUESTIONS_PER_GENERATION,
} from '@/lib/profile-config';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

export const setProfileBioAction = authActionClient
  .inputSchema(z.object({ bio: z.string().max(PROFILE_BIO_MAX_LENGTH) }))
  .action(async ({ parsedInput }) => {
    setProfileBio(parsedInput.bio);
    logAudit('profile.bio.update');
    revalidatePath('/settings/profile');
  });

export const appendProfileQaAction = authActionClient
  .inputSchema(
    z.object({
      questions: z
        .array(z.string().min(1).max(PROFILE_QUESTION_MAX_LENGTH))
        .min(1)
        .max(PROFILE_QUESTIONS_PER_GENERATION.max),
    }),
  )
  .action(async ({ parsedInput }) => {
    insertProfileQaItems(parsedInput.questions);
    logAudit('profile.qa.create', { count: parsedInput.questions.length });
    revalidatePath('/settings/profile');
    return listProfileQa();
  });

export const updateProfileQaAnswerAction = authActionClient
  .inputSchema(
    z.object({
      id: z.number().int().positive(),
      answer: z.string().max(PROFILE_ANSWER_MAX_LENGTH),
    }),
  )
  .action(async ({ parsedInput }) => {
    updateProfileQaAnswer(parsedInput.id, parsedInput.answer);
    logAudit('profile.qa.update', { id: parsedInput.id });
    revalidatePath('/settings/profile');
  });

export const deleteProfileQaAction = authActionClient
  .inputSchema(z.object({ id: z.number().int().positive() }))
  .action(async ({ parsedInput }) => {
    deleteProfileQaItem(parsedInput.id);
    logAudit('profile.qa.delete', { id: parsedInput.id });
    revalidatePath('/settings/profile');
  });

