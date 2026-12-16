import { describe, expect, it } from 'vitest';
import { PROMPT_LANGUAGE } from '@/lib/ai/prompt-language';
import { profileQuestionsRequest } from './profile-questions';

describe('profileQuestionsRequest', () => {
  it('with no notes, the user message is exactly what it was before the notes existed', () => {
    const { user } = profileQuestionsRequest('en', ['Any pets?', 'Where do you work?'], [], []);
    expect(user).toBe(
      [
        '## Questions already in profile (do NOT duplicate or paraphrase any of these):',
        '- Any pets?',
        '- Where do you work?',
        '',
        '## Task',
        PROMPT_LANGUAGE.en.profileQuestions.taskLine,
      ].join('\n'),
    );
    expect(profileQuestionsRequest('en', [], [], []).user).toContain('(none yet)');
  });

  it('lists the inferred notes with their kind and never an asking tip', () => {
    const { user, system } = profileQuestionsRequest('en', ['Any pets?'], [
      { kind: 'value', text: 'Values quiet evenings.' },
      { kind: 'situation', text: 'Is between jobs.' },
      { kind: 'asking', text: 'Ask about the garden gently.' },
    ], []);
    expect(user).toContain('- (value) Values quiet evenings.');
    expect(user).toContain('- (situation) Is between jobs.');
    expect(user).not.toContain('garden');
    expect(user.indexOf('## What an AI inferred')).toBeGreaterThan(user.indexOf('## Questions already'));
    expect(user.indexOf('## What an AI inferred')).toBeLessThan(user.indexOf('## Task'));
    expect(system).toContain('confirm or correct');
  });

  it('leaves the notes section out when only asking tips exist', () => {
    const { user } = profileQuestionsRequest('en', [], [{ kind: 'asking', text: 'Keep it light.' }], []);
    expect(user).not.toContain('inferred');
    expect(user).not.toContain('Keep it light.');
  });

  it('lists the user\'s own facts as confirmed, trimmed and without blank ones, before the inferred notes', () => {
    const { user, system } = profileQuestionsRequest(
      'en',
      ['Any pets?'],
      [{ kind: 'value', text: 'Values quiet evenings.' }],
      [{ text: '  Has two children.  ' }, { text: '   ' }, { text: 'Works as a baker.' }],
    );
    expect(user).toContain(
      [
        '## Confirmed by the user (facts they wrote about themselves; do not ask about these):',
        '- Has two children.',
        '- Works as a baker.',
        '',
        '## What an AI inferred',
      ].join('\n'),
    );
    expect(user.indexOf('## Confirmed')).toBeGreaterThan(user.indexOf('## Questions already'));
    expect(system).toContain('facts the user confirmed about themselves');
    // Blank facts only: no section.
    expect(profileQuestionsRequest('en', [], [], [{ text: ' ' }]).user).not.toContain('Confirmed');
  });
});
