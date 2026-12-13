'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/provider';
import { DictationButton } from './dictation/DictationButton';
import { CircleMinus, Pencil, Plus, RefreshCw, Sparkles } from 'lucide-react';
import {
  FORM_QUESTIONS_MAX,
  QA_ANSWER_MAX_LENGTH,
  QA_QUESTION_MAX_LENGTH,
} from '@/lib/ai/question-config';

export type QaPair = { question: string; answer: string };

/** One answer box with its own dictation button (each needs its own textarea ref). */
function AnswerField({ value, onChange }: { value: string; onChange: (next: string) => void }) {
  const d = useI18n();
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div>
      <Textarea
        ref={ref}
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={d.entry.questions.answerPlaceholder}
        maxLength={QA_ANSWER_MAX_LENGTH}
        className='resize-y'
      />
      <div className='mt-1 flex justify-end'>
        <DictationButton value={value} onChange={onChange} targetRef={ref} maxLength={QA_ANSWER_MAX_LENGTH} />
      </div>
    </div>
  );
}

type EntryQuestionsProps = {
  pairs: QaPair[];
  loading: boolean;
  loadingIndex: number | null;
  appending: boolean;
  error: string | null;
  onFetch: () => void;
  onRegenerate: () => void;
  onRegenerateOne: (index: number) => void;
  onAppendOne: () => void;
  onAnswerChange: (index: number, value: string) => void;
  onQuestionChange: (index: number, value: string) => void;
  onDeleteOne: (index: number) => void;
};

export function EntryQuestions({
  pairs,
  loading,
  loadingIndex,
  appending,
  error,
  onFetch,
  onRegenerate,
  onRegenerateOne,
  onAppendOne,
  onAnswerChange,
  onQuestionChange,
  onDeleteOne,
}: EntryQuestionsProps) {
  const d = useI18n();
  const [deleteConfirmIndex, setDeleteConfirmIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const busy = loading || appending || loadingIndex !== null;

  function startEditing(index: number, question: string) {
    setDraft(question);
    setEditingIndex(index);
  }

  function commitEditing() {
    if (editingIndex === null) return;
    const trimmed = draft.trim();
    // Keep the original question if the user cleared it — no empty questions.
    if (trimmed.length > 0) {
      onQuestionChange(editingIndex, trimmed);
    }
    setEditingIndex(null);
  }

  function cancelEditing() {
    setEditingIndex(null);
  }
  // Full-set loading skeletons (initial fetch or "different questions")
  if (loading) {
    return (
      <div className='mt-4 flex flex-col gap-3'>
        {[0, 1, 2].map((i) => (
          <div key={i} className='flex flex-col gap-1.5'>
            <div className='h-3.5 w-2/3 animate-pulse rounded bg-muted' />
            <div className='h-16 w-full animate-pulse rounded-lg bg-muted' />
          </div>
        ))}
      </div>
    );
  }

  // Initial state — single button to fetch
  if (pairs.length === 0) {
    if (error) {
      return (
        <div className='mt-4 flex items-center gap-2'>
          <p className='text-xs text-destructive'>{error}</p>
          <Button type='button' variant='ghost' size='sm' onClick={onFetch} className='touch-target'>
            {d.entry.questions.retry}
          </Button>
        </div>
      );
    }
    return (
      <div className='mt-4'>
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={onFetch}
          className='touch-target text-muted-foreground'
        >
          <Sparkles className='size-3.5' />
          {d.entry.questions.ask}
        </Button>
      </div>
    );
  }

  // Questions + answers (with per-slot regen)
  return (
    <div className='mt-4 flex flex-col gap-3'>
      {pairs.map((pair, idx) => {
        const isSlotLoading = loadingIndex === idx;
        if (isSlotLoading) {
          return (
            <div key={idx} className='flex flex-col gap-1.5'>
              <div className='h-3.5 w-2/3 animate-pulse rounded bg-muted' />
              <div className='h-16 w-full animate-pulse rounded-lg bg-muted' />
            </div>
          );
        }
        return (
          <div key={idx} className='flex flex-col gap-1.5'>
            {editingIndex === idx ? (
              <Textarea
                autoFocus
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commitEditing}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    commitEditing();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    cancelEditing();
                  }
                }}
                maxLength={QA_QUESTION_MAX_LENGTH}
                placeholder={d.entry.questions.questionPlaceholder}
                className='resize-y text-sm'
              />
            ) : (
            <div className='flex items-start justify-between gap-2'>
              <p className='text-sm text-muted-foreground'>{pair.question}</p>
              <div className='flex shrink-0 gap-0.5'>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  onClick={() => startEditing(idx, pair.question)}
                  disabled={busy}
                  title={d.entry.questions.editQuestion}
                  aria-label={d.entry.questions.editQuestion}
                  className='touch-target text-muted-foreground/60'
                >
                  <Pencil className='size-3' />
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  onClick={() => onRegenerateOne(idx)}
                  disabled={busy}
                  title={d.entry.questions.replaceQuestion}
                  aria-label={d.entry.questions.replaceQuestion}
                  className='touch-target text-muted-foreground/60'
                >
                  <RefreshCw className='size-3' />
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  onClick={() => {
                    if (pair.answer.trim().length > 0) {
                      setDeleteConfirmIndex(idx);
                    } else {
                      onDeleteOne(idx);
                    }
                  }}
                  disabled={busy}
                  title={d.common.deleteQuestion}
                  aria-label={d.common.deleteQuestion}
                  className='touch-target text-muted-foreground/60 hover:text-destructive'
                >
                  <CircleMinus className='size-3' />
                </Button>
              </div>
            </div>
            )}
            <AnswerField value={pair.answer} onChange={(next) => onAnswerChange(idx, next)} />
          </div>
        );
      })}
      {appending && (
        <div className='flex flex-col gap-1.5'>
          <div className='h-3.5 w-2/3 animate-pulse rounded bg-muted' />
          <div className='h-16 w-full animate-pulse rounded-lg bg-muted' />
        </div>
      )}
      {error && <p className='text-xs text-destructive'>{error}</p>}
      <div className='flex flex-wrap items-center gap-1'>
        <Button
          type='button'
          variant='ghost'
          size='sm'
          onClick={onRegenerate}
          disabled={busy}
          className='touch-target text-muted-foreground'
        >
          <RefreshCw className='size-3.5' />
          {d.entry.questions.regenerateAll}
        </Button>
        {pairs.length < FORM_QUESTIONS_MAX && (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={onAppendOne}
            disabled={busy}
            className='touch-target text-muted-foreground'
          >
            <Plus className='size-3.5' />
            {d.entry.questions.addOne}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={deleteConfirmIndex !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteConfirmIndex(null);
        }}
        title={d.common.deleteQuestionTitle}
        description={d.common.deleteQuestionDescription}
        confirmLabel={d.common.delete}
        onConfirm={() => {
          if (deleteConfirmIndex !== null) {
            onDeleteOne(deleteConfirmIndex);
            setDeleteConfirmIndex(null);
          }
        }}
      />
    </div>
  );
}
