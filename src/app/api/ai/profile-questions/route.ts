export const dynamic = 'force-dynamic';

import { listLiveNotes } from '@/db/queries/ai-notes';
import { lockCurrentProfileVersion } from '@/db/queries/profile';
import { factRefs, noteRefs } from '@/lib/ai/prompt-context';
import { inferredNotes } from '@/lib/ai/prompts/profile-context';
import { respondWithAnswer } from '@/lib/ai/respond';
import { refToken } from '@/lib/ai-log/placeholders';
import { profileQuestionsRequest } from '@/lib/ai/prompts/profile-questions';
import { getDict, getLocale } from '@/i18n/request';
import { withSession } from '@/lib/api-route';
import { limitAi } from '@/lib/rate-limit';

export const POST = withSession(async () => {
  const d = await getDict();
  // The language the model must answer in, resolved once for the whole
  // request: the same setting that decides the interface language.
  const locale = await getLocale();
  // Read here rather than sent by the client: the database has every question,
  // so the list cannot outgrow a request limit (it used to stop at 20, and every
  // generation after that failed) or differ from what is stored. They come from
  // the locked profile version, so the version this request sent stays as sent.
  const profile = lockCurrentProfileVersion();
  const qa = profile?.qa ?? [];
  // The user's own facts, from the same locked version: confirmed, so the
  // model is told not to ask about them.
  const facts = profile?.facts ?? [];
  // The asking tips are not sent (see profileQuestionsRequest), so they get no reference.
  const notes = inferredNotes(listLiveNotes());

  return respondWithAnswer({
    feature: 'profile-questions',
    d,
    request: profileQuestionsRequest(locale, qa.map((q) => q.question), notes, facts),
    // The AI log keeps a reference to each question instead of a copy.
    refs: [
      ...(profile
        ? qa.map((q) => ({ token: refToken('pv', profile.id, `qa.${q.position}.question`), value: q.question }))
        : []),
      ...(profile ? factRefs(profile) : []),
      ...noteRefs(notes),
    ],
  });
}, { limit: limitAi, limitMessage: (d) => d.errors.api.tooFast });

