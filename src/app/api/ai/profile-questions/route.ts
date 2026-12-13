export const dynamic = 'force-dynamic';

import { lockCurrentProfileVersion } from '@/db/queries/profile';
import { respondWithAnswer } from '@/lib/ai/respond';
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
  const existingQuestions = (lockCurrentProfileVersion()?.qa ?? []).map((q) => q.question);

  return respondWithAnswer({
    event: 'ai.profile-questions',
    d,
    request: profileQuestionsRequest(locale, existingQuestions),
  });
}, { limit: limitAi, limitMessage: (d) => d.errors.api.tooFast });

