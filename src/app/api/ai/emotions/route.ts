export const dynamic = 'force-dynamic';

import { getPopularEmotions } from '@/db/queries/emotions';
import { respondWithForcedTool } from '@/lib/ai/forced-tool';
import { emotionsRequest } from '@/lib/ai/prompts/emotions';
import { getDict, getLocale } from '@/i18n/request';
import { withSession } from '@/lib/api-route';
import { limitAi } from '@/lib/rate-limit';
import { NextResponse } from 'next/server';
import { z } from 'zod';

const requestSchema = z.object({
  currentEmotions: z.array(z.string().min(1).max(200)).max(50).optional(),
  entryContent: z.string().max(4000).optional(),
});

export const POST = withSession(async (req) => {
  const d = await getDict();
  // The language the model falls back to when the entry itself does not say
  // which one it is in, resolved once for the whole request.
  const locale = await getLocale();
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    rawBody = {};
  }
  const parsed = requestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: d.errors.api.invalidRequestBody }, { status: 400 });
  }
  const { currentEmotions = [], entryContent } = parsed.data;

  return respondWithForcedTool({
    event: 'ai.emotions',
    d,
    request: emotionsRequest(locale, {
      popularEmotions: getPopularEmotions(50).map((e) => e.display_name),
      currentEmotions,
      entryContent,
    }),
  });
}, { limit: limitAi, limitMessage: (d) => d.errors.api.tooFast });

