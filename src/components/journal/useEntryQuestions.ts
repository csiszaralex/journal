'use client';

import { useRef, useState, type ComponentProps, type Dispatch } from 'react';
import { useI18n } from '@/i18n/provider';
import { MAX_REJECTED_QUESTIONS } from '@/lib/ai/question-config';
import type { QuestionItem } from '@/lib/ai/prompts/questions';
import type { EntryKind } from '@/lib/entry-kind';
import type { ConfirmDialog } from '@/components/confirm-dialog';
import type { EntryQuestions } from './EntryQuestions';
import type { FormAction, FormState } from './entry-form-state';

type QuestionsRequest = {
  count?: number;
  existingQuestions?: string[];
  rejectedQuestions?: string[];
};

type QuestionsResult = { questions: QuestionItem[] } | { error: string };

/**
 * The AI questions of the entry form: asking for a set, regenerating the set or
 * one question, appending one, and the confirm dialog that guards typed answers
 * before a regeneration throws them away. The questions themselves live in the
 * form's reducer, because the draft and the save read them from there too.
 *
 * Returns the props of EntryQuestions and of its ConfirmDialog.
 */
export function useEntryQuestions(
  state: FormState,
  dispatch: Dispatch<FormAction>,
  kind: EntryKind,
) {
  const d = useI18n();
  const isSummary = kind === 'summary';
  // Which regeneration waits for a yes because it would drop typed answers:
  // the whole set, or the question at this index.
  const [regenerateConfirm, setRegenerateConfirm] = useState<'all' | number | null>(null);
  // Every question regenerated away in this form, sent along so the model does
  // not come back to a theme the user already turned down.
  const rejectedQuestionsRef = useRef<string[]>([]);

  async function requestQuestions(request: QuestionsRequest): Promise<QuestionsResult> {
    try {
      const trimmed = state.textValue.trim();
      const res = await fetch('/api/ai/questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          todayText: trimmed || undefined,
          ...request,
          referenceDate: state.entryDate,
          mode: kind,
          periodStart: isSummary ? state.periodStart : undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { questions?: QuestionItem[]; error?: string }
        | null;
      if (!res.ok || !data || !Array.isArray(data.questions)) {
        return { error: data?.error ?? d.common.networkError };
      }
      return { questions: data.questions };
    } catch {
      return { error: d.common.networkError };
    }
  }

  async function fetchQuestions(opts?: { existingQuestions?: string[] }) {
    dispatch({ type: 'QA_REQUEST_START' });
    const result = await requestQuestions({ existingQuestions: opts?.existingQuestions });
    if ('error' in result) dispatch({ type: 'QA_REQUEST_ERROR', error: result.error });
    else dispatch({ type: 'QA_REQUEST_SUCCESS', questions: result.questions });
  }

  function regenerateAllQuestions() {
    // Send current questions so the AI gives a substantively different set.
    const existingQuestions = state.qaPairs.map((p) => p.question);
    void fetchQuestions({ existingQuestions });
  }

  async function regenerateOneQuestion(index: number) {
    const target = state.qaPairs[index];
    if (!target) return;
    dispatch({ type: 'QA_REPLACE_ONE_START', index });
    // The other slots must not be duplicated; the one being replaced joins the
    // rejected list, which the model is told to steer away from entirely.
    const existingQuestions = state.qaPairs.filter((_, i) => i !== index).map((p) => p.question);
    rejectedQuestionsRef.current = [
      ...rejectedQuestionsRef.current.filter((q) => q !== target.question),
      target.question,
    ].slice(-MAX_REJECTED_QUESTIONS);
    const result = await requestQuestions({
      count: 1,
      existingQuestions,
      rejectedQuestions: rejectedQuestionsRef.current,
    });
    const item = 'questions' in result ? result.questions[0] : undefined;
    if (item) dispatch({ type: 'QA_REPLACE_ONE_SUCCESS', index, item });
    else dispatch({ type: 'QA_REPLACE_ONE_ERROR', error: errorOf(result) });
  }

  async function appendOneQuestion() {
    dispatch({ type: 'QA_APPEND_ONE_START' });
    const existingQuestions = state.qaPairs.map((p) => p.question);
    const result = await requestQuestions({ count: 1, existingQuestions });
    const item = 'questions' in result ? result.questions[0] : undefined;
    if (item) dispatch({ type: 'QA_APPEND_ONE_SUCCESS', item });
    else dispatch({ type: 'QA_APPEND_ONE_ERROR', error: errorOf(result) });
  }

  function errorOf(result: QuestionsResult) {
    return 'error' in result ? result.error : d.common.networkError;
  }

  const questionsProps: ComponentProps<typeof EntryQuestions> = {
    pairs: state.qaPairs,
    loading: state.qaLoading,
    loadingIndex: state.qaLoadingIndex,
    appending: state.qaAppending,
    error: state.qaError,
    onFetch: () => void fetchQuestions(),
    onRegenerate: () => {
      const hasAnswers = state.qaPairs.some((p) => p.answer.trim().length > 0);
      if (hasAnswers) setRegenerateConfirm('all');
      else regenerateAllQuestions();
    },
    onRegenerateOne: (index) => {
      const target = state.qaPairs[index];
      if (!target) return;
      if (target.answer.trim().length > 0) setRegenerateConfirm(index);
      else void regenerateOneQuestion(index);
    },
    onAppendOne: () => void appendOneQuestion(),
    onAnswerChange: (index, value) => dispatch({ type: 'QA_ANSWER_CHANGE', index, value }),
    onQuestionChange: (index, value) => dispatch({ type: 'QA_QUESTION_CHANGE', index, value }),
    onDeleteOne: (index) => dispatch({ type: 'QA_DELETE_ONE', index }),
  };

  const confirmProps: ComponentProps<typeof ConfirmDialog> = {
    open: regenerateConfirm !== null,
    onOpenChange: (open) => {
      if (!open) setRegenerateConfirm(null);
    },
    ...(regenerateConfirm === 'all'
      ? d.entry.form.regenerateAllConfirm
      : d.entry.form.regenerateOneConfirm),
    // Ctrl+G / Ctrl+Shift+G on an answered question opens this from an answer
    // field: Enter confirms, and EntryQuestions moves focus once the new
    // question arrives.
    focusConfirm: true,
    onConfirm: () => {
      const target = regenerateConfirm;
      setRegenerateConfirm(null);
      if (target === 'all') regenerateAllQuestions();
      else if (target !== null) void regenerateOneQuestion(target);
    },
  };

  return { questionsProps, confirmProps };
}
