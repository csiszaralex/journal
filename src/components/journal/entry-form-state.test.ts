import { describe, expect, it } from 'vitest';
import type { EntryTemplate } from '@/db/queries/templates';
import { formReducer, stateSnapshot, type FormState } from './entry-form-state';

function state(over: Partial<FormState> = {}): FormState {
  return {
    entryDate: '2026-12-10',
    periodStart: '2026-12-10',
    textValue: '',
    moodScore: undefined,
    energyScore: undefined,
    tags: [],
    tagKey: 0,
    emotions: [],
    emotionKey: 0,
    qaPairs: [],
    qaLoading: false,
    qaLoadingIndex: null,
    qaAppending: false,
    qaError: null,
    pendingDraft: null,
    ...over,
  };
}

function template(over: Partial<EntryTemplate> = {}): EntryTemplate {
  return {
    id: 't1',
    name: 'Reggel',
    text: 'Ma azt szeretném…',
    default_mood: 4,
    default_energy: 3,
    created_at: 0,
    ...over,
  };
}

const pairs = [
  { question: 'Mi ment jól?', answer: 'A séta' },
  { question: 'Mi volt nehéz?', answer: '' },
  { question: 'Mit tanultál?', answer: 'Türelmet' },
];

describe('formReducer', () => {
  it('RESET empties the form, collapses the period onto the day and remounts the pickers', () => {
    const before = state({
      entryDate: '2026-12-08',
      periodStart: '2026-12-01',
      textValue: 'szöveg',
      moodScore: 2,
      energyScore: 5,
      tags: ['munka'],
      tagKey: 3,
      emotions: ['öröm'],
      emotionKey: 7,
      qaPairs: pairs,
      qaError: 'hiba',
    });
    const after = formReducer(before, { type: 'RESET', todayStr: '2026-12-10' });
    expect(after).toEqual(
      state({ entryDate: '2026-12-10', periodStart: '2026-12-10', tagKey: 4, emotionKey: 8 }),
    );
  });

  it('APPLY_TEMPLATE fills only what is still empty', () => {
    const empty = formReducer(state(), { type: 'APPLY_TEMPLATE', template: template() });
    expect(empty).toMatchObject({ textValue: 'Ma azt szeretném…', moodScore: 4, energyScore: 3 });

    const filled = formReducer(state({ textValue: 'saját', moodScore: 1, energyScore: 2 }), {
      type: 'APPLY_TEMPLATE',
      template: template(),
    });
    expect(filled).toMatchObject({ textValue: 'saját', moodScore: 1, energyScore: 2 });
  });

  it('APPLY_TEMPLATE leaves the scores unset when the template has none, and remounts the pickers', () => {
    const after = formReducer(state({ tagKey: 1, emotionKey: 1 }), {
      type: 'APPLY_TEMPLATE',
      template: template({ text: '', default_mood: null, default_energy: null }),
    });
    expect(after).toMatchObject({
      textValue: '',
      moodScore: undefined,
      energyScore: undefined,
      tagKey: 2,
      emotionKey: 2,
    });
  });

  it('RESTORE_DRAFT rewrites the form and clears the pending offer in one update', () => {
    const before = state({ pendingDraft: { text: 'piszkozat' }, tags: ['régi'], tagKey: 5 });
    const after = formReducer(before, {
      type: 'RESTORE_DRAFT',
      text: 'piszkozat',
      moodScore: 3,
      energyScore: undefined,
      date: undefined,
      periodStart: '2026-12-01',
      tags: ['új'],
      emotions: undefined,
      qaPairs: pairs,
    });
    expect(after).toMatchObject({
      textValue: 'piszkozat',
      moodScore: 3,
      entryDate: '2026-12-10',
      periodStart: '2026-12-01',
      tags: ['új'],
      tagKey: 6,
      emotions: [],
      emotionKey: 0,
      qaPairs: pairs,
      pendingDraft: null,
    });
  });

  it('RESTORE_DRAFT remounts a picker for an empty list too, but not for a missing one', () => {
    const after = formReducer(state({ tags: ['munka'], emotions: ['öröm'] }), {
      type: 'RESTORE_DRAFT',
      text: '',
      moodScore: undefined,
      energyScore: undefined,
      date: undefined,
      periodStart: undefined,
      tags: [],
      emotions: undefined,
      qaPairs: undefined,
    });
    expect(after).toMatchObject({ tags: [], tagKey: 1, emotions: ['öröm'], emotionKey: 0 });
  });

  it('QA_REQUEST_SUCCESS replaces every pair with unanswered questions', () => {
    const after = formReducer(state({ qaPairs: pairs, qaLoading: true }), {
      type: 'QA_REQUEST_SUCCESS',
      questions: [{ question: 'Egy?', placeholder: 'Kezdd így…' }, { question: 'Kettő?' }],
    });
    expect(after).toMatchObject({
      qaLoading: false,
      qaPairs: [
        { question: 'Egy?', answer: '', placeholder: 'Kezdd így…' },
        { question: 'Kettő?', answer: '', placeholder: undefined },
      ],
    });
  });

  it('QA_REPLACE_ONE_SUCCESS swaps one question and drops only its answer', () => {
    const after = formReducer(state({ qaPairs: pairs, qaLoadingIndex: 0 }), {
      type: 'QA_REPLACE_ONE_SUCCESS',
      index: 0,
      item: { question: 'Mi tett boldoggá?', placeholder: 'Ami boldoggá tett…' },
    });
    expect(after.qaLoadingIndex).toBeNull();
    expect(after.qaPairs).toEqual([
      { question: 'Mi tett boldoggá?', answer: '', placeholder: 'Ami boldoggá tett…' },
      pairs[1],
      pairs[2],
    ]);
  });

  it('QA_QUESTION_CHANGE drops the placeholder of that pair only', () => {
    const withPlaceholders = pairs.map((p) => ({ ...p, placeholder: 'Kezdd így…' }));
    const after = formReducer(state({ qaPairs: withPlaceholders }), {
      type: 'QA_QUESTION_CHANGE',
      index: 1,
      value: 'Átírt kérdés?',
    });
    expect(after.qaPairs[1]).toEqual({ question: 'Átírt kérdés?', answer: pairs[1].answer, placeholder: undefined });
    expect(after.qaPairs[0]).toEqual(withPlaceholders[0]);
    expect(after.qaPairs[2]).toEqual(withPlaceholders[2]);
  });

  it('QA_APPEND_ONE_SUCCESS adds an unanswered question at the end', () => {
    const after = formReducer(state({ qaPairs: pairs, qaAppending: true }), {
      type: 'QA_APPEND_ONE_SUCCESS',
      item: { question: 'Holnap?', placeholder: 'Holnap majd…' },
    });
    expect(after.qaAppending).toBe(false);
    expect(after.qaPairs).toEqual([...pairs, { question: 'Holnap?', answer: '', placeholder: 'Holnap majd…' }]);
  });

  it('QA_DELETE_ONE removes exactly the given pair', () => {
    const after = formReducer(state({ qaPairs: pairs }), { type: 'QA_DELETE_ONE', index: 1 });
    expect(after.qaPairs).toEqual([pairs[0], pairs[2]]);
  });

  it('a failed QA request keeps the questions and records the error', () => {
    const after = formReducer(state({ qaPairs: pairs, qaAppending: true }), {
      type: 'QA_APPEND_ONE_ERROR',
      error: 'nem sikerült',
    });
    expect(after).toMatchObject({ qaAppending: false, qaError: 'nem sikerült', qaPairs: pairs });
  });

  it('EMOTIONS_AI_ADD skips case-insensitive duplicates and is a no-op when nothing is new', () => {
    const before = state({ emotions: ['Öröm'], emotionKey: 2 });
    const added = formReducer(before, { type: 'EMOTIONS_AI_ADD', newEmotions: ['öröm', 'hála'] });
    expect(added).toMatchObject({ emotions: ['Öröm', 'hála'], emotionKey: 3 });
    expect(formReducer(before, { type: 'EMOTIONS_AI_ADD', newEmotions: ['ÖRÖM'] })).toBe(before);
  });
});

describe('stateSnapshot', () => {
  it('drops unanswered questions and gives a period only for a summary', () => {
    const s = state({ periodStart: '2026-12-01', moodScore: 3, qaPairs: pairs });
    expect(stateSnapshot(s, false)).toMatchObject({
      mood: 3,
      energy: null,
      period: null,
      qaPairs: [pairs[0], pairs[2]],
    });
    expect(stateSnapshot(s, true).period).toEqual({ from: '2026-12-01', to: '2026-12-10' });
  });
});
