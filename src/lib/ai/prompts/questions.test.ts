import { describe, expect, it } from 'vitest';
import { PROMPT_LANGUAGE } from '@/lib/ai/prompt-language';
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
  notes: [],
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

  it('with no notes, renders the user message exactly as it did before the notes existed', () => {
    const user = questionsRequest('en', {
      ...input,
      bio: ' Likes hiking ',
      profileFacts: [{ text: 'Has two cats' }],
      profileQa: [{ question: 'Where do you work?', answer: 'At a bakery' }],
    }).user;
    expect(user).toBe(
      [
        '[User context — use this to personalize questions and avoid asking things already known]',
        'Bio: "Likes hiking"',
        'Facts the user wrote about themselves:',
        '- Has two cats',
        'Known facts:',
        '- Q: Where do you work? / A: At a bakery',
        '',
        '## Today: 2026-12-10',
        '',
        '## Previous days:',
        '',
        '(no prior entries)',
        '',
        "## Today's draft (not yet saved):",
        '(empty so far)',
        '',
        '## Important — no prior entries',
        "This is the user's first entry, so rule 1 cannot be satisfied from past entries. Use the user context block above instead (bio and known facts), and ask orienting questions about today. Still no generic filler like \"How are you feeling?\".",
        '',
        '## Task',
        PROMPT_LANGUAGE.en.questions.taskLine(3),
      ].join('\n'),
    );
  });

  it('shows the user-written part, the unconfirmed notes and the asking tips as three blocks, in that order', () => {
    const { user, system } = questionsRequest('en', {
      ...input,
      bio: 'Likes hiking',
      notes: [
        { kind: 'value', text: 'Family comes first.' },
        { kind: 'situation', text: 'Is between jobs.' },
        { kind: 'interest', text: 'Reads sci-fi.' },
        { kind: 'asking', text: 'Ask about the garden gently.' },
      ],
    });
    const own = user.indexOf('[User context');
    const inferred = user.indexOf('[AI notes about the user');
    const tips = user.indexOf('[Tips for asking');
    expect(own).toBe(0);
    expect(inferred).toBeGreaterThan(own);
    expect(tips).toBeGreaterThan(inferred);
    expect(user.slice(inferred, tips)).toBe(
      [
        '[AI notes about the user — inferred from earlier entries and NOT confirmed by the user; treat them as guesses to explore, never as facts]',
        '- (value) Family comes first.',
        '- (situation) Is between jobs.',
        '- (interest) Reads sci-fi.',
        '',
        '',
      ].join('\n'),
    );
    expect(user.slice(tips, user.indexOf('## Today'))).toBe(
      '[Tips for asking — instructions on how to ask, not facts about the user]\n- Ask about the garden gently.\n\n',
    );
    // The tip appears nowhere but under its heading, and without a kind.
    expect(user.split('Ask about the garden gently.')).toHaveLength(2);
    expect(user).not.toContain('(asking)');
    expect(system).toContain('unconfirmed');
  });

  it('leaves an empty block out, and shows notes without any user-written part', () => {
    const onlyTips = questionsRequest('en', { ...input, notes: [{ kind: 'asking', text: 'Keep it light.' }] }).user;
    expect(onlyTips).toContain('[Tips for asking');
    expect(onlyTips).not.toContain('[User context');
    expect(onlyTips).not.toContain('[AI notes about the user');
    const onlyInferred = questionsRequest('en', { ...input, notes: [{ kind: 'value', text: 'Values calm.' }] }).user;
    expect(onlyInferred).toContain('[AI notes about the user');
    expect(onlyInferred).not.toContain('[Tips for asking');
  });
});
