'use server';

import { logAudit } from '@/db/queries/audit';
import {
  addProfileFact,
  deleteProfileFact,
  deleteProfileQaItem,
  insertProfileQaItems,
  listProfileQa,
  setProfileBio,
  updateProfileFact,
  updateProfileQaAnswer,
} from '@/db/queries/profile';
import { getDict } from '@/i18n/request';
import { ActionError, authActionClient } from '@/lib/safe-action';
import {
  PROFILE_ANSWER_MAX_LENGTH,
  PROFILE_BIO_MAX_LENGTH,
  PROFILE_FACT_MAX_LENGTH,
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


// The text is only length-checked by the schema; the empty check is here so
// its message comes from the dictionary (a fact of spaces is as empty as '').
async function cleanFactText(text: string): Promise<string> {
  const trimmed = text.trim();
  if (trimmed === '') throw new ActionError((await getDict()).profile.facts.empty);
  return trimmed;
}

export const addProfileFactAction = authActionClient
  .inputSchema(z.object({ text: z.string().max(PROFILE_FACT_MAX_LENGTH) }))
  .action(async ({ parsedInput }) => {
    const fact = addProfileFact(await cleanFactText(parsedInput.text));
    logAudit('profile.fact.create', { id: fact.id });
    revalidatePath('/settings/profile');
    return fact;
  });

export const updateProfileFactAction = authActionClient
  .inputSchema(z.object({ id: z.number().int().positive(), text: z.string().max(PROFILE_FACT_MAX_LENGTH) }))
  .action(async ({ parsedInput }) => {
    updateProfileFact(parsedInput.id, await cleanFactText(parsedInput.text));
    logAudit('profile.fact.update', { id: parsedInput.id });
    revalidatePath('/settings/profile');
  });

export const deleteProfileFactAction = authActionClient
  .inputSchema(z.object({ id: z.number().int().positive() }))
  .action(async ({ parsedInput }) => {
    deleteProfileFact(parsedInput.id);
    logAudit('profile.fact.delete', { id: parsedInput.id });
    revalidatePath('/settings/profile');
  });
