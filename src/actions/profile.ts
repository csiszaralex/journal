'use server';

import { listLiveNotes, moveNoteToFacts, userDeleteNote } from '@/db/queries/ai-notes';
import { logAudit } from '@/db/queries/audit';
import {
  addProfileFact,
  deleteProfileFact,
  deleteProfileQaItem,
  EmptyProfileFactError,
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


// The text is only length-checked by the schema; the query refuses an empty
// one (EmptyProfileFactError, a fact of spaces is as empty as ''), and this
// turns that into the dictionary's message.
async function withFactText<T>(write: () => T): Promise<T> {
  try {
    return write();
  } catch (err) {
    if (err instanceof EmptyProfileFactError) throw new ActionError((await getDict()).profile.facts.empty);
    throw err;
  }
}

export const addProfileFactAction = authActionClient
  .inputSchema(z.object({ text: z.string().max(PROFILE_FACT_MAX_LENGTH) }))
  .action(async ({ parsedInput }) => {
    const fact = await withFactText(() => addProfileFact(parsedInput.text));
    logAudit('profile.fact.create', { id: fact.id });
    revalidatePath('/settings/profile');
    return fact;
  });

export const updateProfileFactAction = authActionClient
  .inputSchema(z.object({ id: z.number().int().positive(), text: z.string().max(PROFILE_FACT_MAX_LENGTH) }))
  .action(async ({ parsedInput }) => {
    await withFactText(() => updateProfileFact(parsedInput.id, parsedInput.text));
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

// A live note is looked up first so a note that is already gone (deleted in
// another tab, or by the AI since the page was drawn) reads as a message in the
// person's language instead of the generic failure.
async function requireLiveNote(id: string) {
  const note = listLiveNotes().find((n) => n.id === id);
  if (!note) throw new ActionError((await getDict()).profile.aiNotes.gone);
  return note;
}

const aiNoteInput = z.object({ id: z.string().min(1) });

export const deleteAiNoteAction = authActionClient.inputSchema(aiNoteInput).action(async ({ parsedInput }) => {
  await requireLiveNote(parsedInput.id);
  userDeleteNote(parsedInput.id);
  logAudit('profile.ai_note.delete', { id: parsedInput.id });
  revalidatePath('/settings/profile');
});

export const moveAiNoteAction = authActionClient.inputSchema(aiNoteInput).action(async ({ parsedInput }) => {
  const note = await requireLiveNote(parsedInput.id);
  if (note.kind === 'asking') throw new ActionError((await getDict()).profile.aiNotes.cannotMove);
  const fact = moveNoteToFacts(parsedInput.id);
  logAudit('profile.ai_note.move', { id: parsedInput.id, fact_id: fact.id });
  revalidatePath('/settings/profile');
});
