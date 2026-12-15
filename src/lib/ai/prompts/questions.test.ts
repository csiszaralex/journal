import { describe, expect, it } from 'vitest';
import { QA_PLACEHOLDER_MAX_LENGTH } from '@/lib/ai/question-config';
import { questionsRequest, type QuestionsInput } from './questions';

const input: QuestionsInput = {
  referenceDate: '2026-12-10',
  priorDays: [],
  count: 3,
  gapThreshold: 7,
  summary: null,
  bio: '',
  profileQa: [],
  profileFacts: [],
};

describe('questionsRequest', () => {
  const req = questionsRequest('hu', input);

  it('keeps a placeholder within the cap and drops a long or blank one', () => {
    const parsed = req.output.parse({
      questions: {
        question_1: { question: 'A?', placeholder: 'Kezdd azzal, hogy…' },
        question_2: { question: 'B?', placeholder: 'x'.repeat(QA_PLACEHOLDER_MAX_LENGTH + 1) },
        question_3: { question: 'C?', placeholder: '  ' },
      },
    });
    expect(parsed.questions).toEqual([
      { question: 'A?', placeholder: 'Kezdd azzal, hogy…' },
      { question: 'B?', placeholder: undefined },
      { question: 'C?', placeholder: undefined },
    ]);
  });

  it('still refuses a slot without a placeholder or with an empty question', () => {
    const slots = (a: unknown) => ({ questions: { question_1: a, question_2: a, question_3: a } });
    expect(req.output.safeParse(slots({ question: 'A?' })).success).toBe(false);
    expect(req.output.safeParse(slots({ question: '', placeholder: 'x' })).success).toBe(false);
  });

  it('asks for a placeholder in the system prompt', () => {
    expect(req.system).toContain('placeholder');
    expect(req.system).toContain('…');
  });

  it('lists the user\'s own facts in the user-written context block', () => {
    const withFacts = questionsRequest('en', {
      ...input,
      profileFacts: [{ text: 'Has two cats' }, { text: '   ' }, { text: 'Runs on Sundays' }],
    });
    expect(withFacts.user).toContain('[User context');
    expect(withFacts.user).toContain('Facts the user wrote about themselves:\n- Has two cats\n- Runs on Sundays');
    // With no bio, answers or facts there is no context block at all.
    expect(questionsRequest('en', input).user).not.toContain('[User context');
    // A fact alone is enough to produce it.
    expect(questionsRequest('en', { ...input, profileFacts: [{ text: 'Only a fact' }] }).user).toContain(
      '[User context',
    );
  });
});
