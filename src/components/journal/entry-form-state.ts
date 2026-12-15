import type { EntryTemplate } from '@/db/queries/templates';
import type { QuestionItem } from '@/lib/ai/prompts/questions';
import type { QaPair } from './EntryQuestions';
import { answeredPairs, type DraftPayload, type EntrySnapshot } from '@/lib/entry-draft';

// tagKey lives in the reducer so it bumps atomically with form state changes
// (RESET, APPLY_TEMPLATE, RESTORE_DRAFT) — avoids a separate setState call in effects.
export type FormState = {
  entryDate: string;
  // Summary entries span periodStart..entryDate; unused (but still tracked) for daily.
  periodStart: string;
  textValue: string;
  moodScore: number | undefined;
  energyScore: number | undefined;
  tags: string[];
  tagKey: number;
  emotions: string[];
  emotionKey: number;
  qaPairs: QaPair[];
  qaLoading: boolean;
  qaLoadingIndex: number | null;
  qaAppending: boolean;
  qaError: string | null;
  // An edit draft found on mount and offered in the banner, waiting for the user to
  // accept or dismiss it. Lives in the reducer so applying it clears the offer in
  // the same atomic update that rewrites the form (see RESTORE_DRAFT). Always null
  // for new entries, which adopt their draft silently instead of asking.
  pendingDraft: DraftPayload | null;
};

export type FormAction =
  | { type: 'SET_DATE'; date: string }
  | { type: 'SET_PERIOD'; from: string; to: string }
  | { type: 'SET_TEXT'; text: string }
  | { type: 'SET_MOOD'; score: number | undefined }
  | { type: 'SET_ENERGY'; score: number | undefined }
  | { type: 'SET_TAGS'; tags: string[] }
  | { type: 'SET_EMOTIONS'; emotions: string[] }
  | { type: 'EMOTIONS_AI_ADD'; newEmotions: string[] }
  | { type: 'RESET'; todayStr: string }
  | { type: 'APPLY_TEMPLATE'; template: EntryTemplate }
  | {
      type: 'RESTORE_DRAFT';
      text: string;
      moodScore: number | undefined;
      energyScore: number | undefined;
      date: string | undefined;
      periodStart: string | undefined;
      tags: string[] | undefined;
      emotions: string[] | undefined;
      qaPairs: QaPair[] | undefined;
    }
  | { type: 'QA_REQUEST_START' }
  | { type: 'QA_REQUEST_SUCCESS'; questions: QuestionItem[] }
  | { type: 'QA_REQUEST_ERROR'; error: string }
  | { type: 'QA_ANSWER_CHANGE'; index: number; value: string }
  | { type: 'QA_QUESTION_CHANGE'; index: number; value: string }
  | { type: 'QA_REPLACE_ONE_START'; index: number }
  | { type: 'QA_REPLACE_ONE_SUCCESS'; index: number; item: QuestionItem }
  | { type: 'QA_REPLACE_ONE_ERROR'; error: string }
  | { type: 'QA_APPEND_ONE_START' }
  | { type: 'QA_APPEND_ONE_SUCCESS'; item: QuestionItem }
  | { type: 'QA_APPEND_ONE_ERROR'; error: string }
  | { type: 'QA_DELETE_ONE'; index: number }
  | { type: 'DRAFT_OFFERED'; draft: DraftPayload }
  | { type: 'DRAFT_DISMISSED' }
  | { type: 'REFRESH_PICKERS' };

export function formReducer(state: FormState, action: FormAction): FormState {
  switch (action.type) {
    case 'SET_DATE':
      return { ...state, entryDate: action.date };
    case 'SET_PERIOD':
      return { ...state, periodStart: action.from, entryDate: action.to };
    case 'SET_TEXT':
      return { ...state, textValue: action.text };
    case 'SET_MOOD':
      return { ...state, moodScore: action.score };
    case 'SET_ENERGY':
      return { ...state, energyScore: action.score };
    case 'SET_TAGS':
      return { ...state, tags: action.tags };
    case 'SET_EMOTIONS':
      return { ...state, emotions: action.emotions };
    case 'EMOTIONS_AI_ADD': {
      const existing = new Set(state.emotions.map((e) => e.toLowerCase()));
      const toAdd = action.newEmotions.filter((e) => !existing.has(e.toLowerCase()));
      if (toAdd.length === 0) return state;
      return {
        ...state,
        emotions: [...state.emotions, ...toAdd],
        emotionKey: state.emotionKey + 1,
      };
    }
    case 'RESET':
      return {
        entryDate: action.todayStr,
        // Collapse the period onto the reset date so periodStart <= entryDate holds.
        periodStart: action.todayStr,
        textValue: '',
        moodScore: undefined,
        energyScore: undefined,
        tags: [],
        tagKey: state.tagKey + 1,
        emotions: [],
        emotionKey: state.emotionKey + 1,
        qaPairs: [],
        qaLoading: false,
        qaLoadingIndex: null,
        qaAppending: false,
        qaError: null,
        // Unreachable in edit mode (RESET only runs for new entries), but a reset
        // form has nothing left that a draft offer could belong to.
        pendingDraft: null,
      };
    case 'APPLY_TEMPLATE':
      return {
        ...state,
        textValue:
          state.textValue === '' && action.template.text ? action.template.text : state.textValue,
        moodScore:
          state.moodScore === undefined && action.template.default_mood != null
            ? action.template.default_mood
            : state.moodScore,
        energyScore:
          state.energyScore === undefined && action.template.default_energy != null
            ? action.template.default_energy
            : state.energyScore,
        tagKey: state.tagKey + 1,
        emotionKey: state.emotionKey + 1,
      };
    case 'RESTORE_DRAFT':
      return {
        ...state,
        textValue: action.text,
        moodScore: action.moodScore,
        energyScore: action.energyScore,
        entryDate: action.date ?? state.entryDate,
        periodStart: action.periodStart ?? state.periodStart,
        tags: action.tags ?? state.tags,
        // Remount the picker for ANY list the draft supplies, including an empty
        // one — which only an edit draft can carry (the user removed every tag).
        // The pickers keep their selection internally, so without a new key they
        // would go on showing chips the restored state no longer has. New-entry
        // restores pass undefined for an empty list, so nothing changes for them.
        tagKey: action.tags ? state.tagKey + 1 : state.tagKey,
        emotions: action.emotions ?? state.emotions,
        emotionKey: action.emotions ? state.emotionKey + 1 : state.emotionKey,
        qaPairs: action.qaPairs ?? state.qaPairs,
        // Applying the draft answers the banner's question, so the offer goes away
        // in the same update that rewrites the form — no second render in between
        // where the banner still points at a draft that is already on screen.
        pendingDraft: null,
      };
    case 'DRAFT_OFFERED':
      return { ...state, pendingDraft: action.draft };
    case 'DRAFT_DISMISSED':
      return { ...state, pendingDraft: null };
    case 'QA_REQUEST_START':
      return { ...state, qaLoading: true, qaLoadingIndex: null, qaError: null };
    case 'QA_REQUEST_SUCCESS':
      return {
        ...state,
        qaLoading: false,
        qaLoadingIndex: null,
        qaError: null,
        qaPairs: action.questions.map((q) => ({ question: q.question, answer: '', placeholder: q.placeholder })),
      };
    case 'QA_REQUEST_ERROR':
      return { ...state, qaLoading: false, qaLoadingIndex: null, qaError: action.error };
    case 'QA_ANSWER_CHANGE':
      return {
        ...state,
        qaPairs: state.qaPairs.map((p, i) =>
          i === action.index ? { ...p, answer: action.value } : p,
        ),
      };
    case 'QA_QUESTION_CHANGE':
      return {
        ...state,
        qaPairs: state.qaPairs.map((p, i) =>
          i === action.index ? { ...p, question: action.value, placeholder: undefined } : p,
        ),
      };
    case 'QA_REPLACE_ONE_START':
      return { ...state, qaLoadingIndex: action.index, qaError: null };
    case 'QA_REPLACE_ONE_SUCCESS':
      return {
        ...state,
        qaLoadingIndex: null,
        qaError: null,
        qaPairs: state.qaPairs.map((p, i) =>
          i === action.index
            ? { question: action.item.question, answer: '', placeholder: action.item.placeholder }
            : p,
        ),
      };
    case 'QA_REPLACE_ONE_ERROR':
      return { ...state, qaLoadingIndex: null, qaError: action.error };
    case 'QA_APPEND_ONE_START':
      return { ...state, qaAppending: true, qaError: null };
    case 'QA_APPEND_ONE_SUCCESS':
      return {
        ...state,
        qaAppending: false,
        qaError: null,
        qaPairs: [...state.qaPairs, { question: action.item.question, answer: '', placeholder: action.item.placeholder }],
      };
    case 'QA_APPEND_ONE_ERROR':
      return { ...state, qaAppending: false, qaError: action.error };
    case 'QA_DELETE_ONE':
      return {
        ...state,
        qaPairs: state.qaPairs.filter((_, i) => i !== action.index),
      };
    case 'REFRESH_PICKERS':
      return {
        ...state,
        tagKey: state.tagKey + 1,
        emotionKey: state.emotionKey + 1,
      };
  }
}

export function stateSnapshot(state: FormState, isSummary: boolean): EntrySnapshot {
  return {
    text: state.textValue,
    mood: state.moodScore ?? null,
    energy: state.energyScore ?? null,
    tags: state.tags,
    emotions: state.emotions,
    qaPairs: answeredPairs(state.qaPairs),
    period: isSummary ? { from: state.periodStart, to: state.entryDate } : null,
  };
}
