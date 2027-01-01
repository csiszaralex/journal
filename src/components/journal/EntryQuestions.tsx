'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n/provider';
import { DictationTextarea } from './dictation/DictationTextarea';
import { focusAfterDelete, questionShortcut, shouldRestoreFocus, withShortcut } from './entry-keys';
import { CircleMinus, Pencil, Plus, RefreshCw, Sparkles } from 'lucide-react';
import {
  FORM_QUESTIONS_MAX,
  QA_ANSWER_MAX_LENGTH,
  QA_QUESTION_MAX_LENGTH,
} from '@/lib/ai/question-config';

/** `placeholder` is the model's text for the answer box; kept in the draft only. */
export type QaPair = { question: string; answer: string; placeholder?: string };

/** One answer box, with dictation inside it. */
function AnswerField({
  value,
  onChange,
  onKeyDown,
  placeholder,
  question,
  ref,
}: {
  value: string;
  onChange: (next: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Falls back to the default text when the question has none. */
  placeholder?: string;
  /** The question it answers; a dictated recording is filed under it. */
  question: string;
  ref: Ref<HTMLTextAreaElement>;
}) {
  const d = useI18n();
  return (
    <DictationTextarea
      ref={ref}
      rows={2}
      value={value}
      onChange={onChange}
      onKeyDown={onKeyDown}
      placeholder={placeholder ?? d.entry.questions.answerPlaceholder}
      maxLength={QA_ANSWER_MAX_LENGTH}
      recordingField={question}
      className='resize-y'
    />
  );
}

type FocusTarget = { answer: number } | 'ask';

/**
 * Where focus goes once an action has finished. `afterLoad` marks an action
 * that loads questions: its target waits until a load has been seen and ended.
 * `origin` is the answer the action started from, where focus goes back to if
 * the load fails while questions are on screen (no retry button there).
 */
type PendingFocus = {
  target: FocusTarget;
  afterLoad: boolean;
  loadSeen: boolean;
  origin: number | null;
};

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
  /** A field of the form is dictating: nothing here may replace or remove an answer field. */
  dictating?: boolean;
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
  dictating = false,
}: EntryQuestionsProps) {
  const d = useI18n();
  const [deleteConfirmIndex, setDeleteConfirmIndex] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const generating = loading || appending || loadingIndex !== null;
  const busy = generating || dictating;

  const rootRef = useRef<HTMLDivElement>(null);
  const answerRefs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const askRef = useRef<HTMLButtonElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  // A ref here rather than in useEntryQuestions: the target is a DOM matter of
  // this block, and the answer-field shortcuts and the buttons both start their
  // actions here. An action behind the regenerate confirm only starts loading
  // once the user confirms (or never, on cancel); `afterLoad` makes the target
  // wait for that load, and the next action's target replaces a cancelled one.
  const pendingFocusRef = useRef<PendingFocus | null>(null);
  // A delete confirmed in the dialog, with answers left: the dialog places this
  // focus itself as it closes (see ConfirmDialog's focusAfterConfirm), because
  // the popup stays mounted while it closes, focus is still inside it when the
  // effect below runs, and the effect would give the target up. The 'ask'
  // target cannot go this way: deleting the last answer swaps the list for the
  // Ask button in the same commit that unmounts the dialog, and base-ui reads
  // focusAfterConfirm during that unmount, before askRef is attached. That
  // target goes through pendingFocusRef instead (see the dialog's onConfirm).
  const deleteFocusRef = useRef<FocusTarget | null>(null);

  function focusAfter(target: FocusTarget, afterLoad: boolean, origin: number | null = null) {
    pendingFocusRef.current = { target, afterLoad, loadSeen: false, origin };
  }

  function targetElement(target: FocusTarget | null): HTMLElement | null {
    if (target === null) return null;
    // With an earlier error still shown, the retry button stands where Ask would.
    if (target === 'ask') return askRef.current ?? retryRef.current;
    return answerRefs.current[target.answer] ?? null;
  }

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    if (generating) {
      pending.loadSeen = true;
      return;
    }
    if (pending.afterLoad && !pending.loadSeen) return;
    pendingFocusRef.current = null;
    if (!shouldRestoreFocus(document.activeElement, rootRef.current, document.body)) return;
    // A load that failed leaves its error set (every start clears it). The
    // retry button is only there without questions; with questions on screen
    // focus goes back to the answer the action started from.
    const element =
      pending.afterLoad && error
        ? (retryRef.current ?? targetElement(pending.origin === null ? null : { answer: pending.origin }))
        : targetElement(pending.target);
    element?.focus();
  });

  function ask() {
    focusAfter({ answer: 0 }, true);
    onFetch();
  }

  /** `origin`: the answer it was started from; the first one from the button. */
  function regenerateAll(origin: number) {
    focusAfter({ answer: 0 }, true, origin);
    onRegenerate();
  }

  function replaceOne(index: number) {
    focusAfter({ answer: index }, true, index);
    onRegenerateOne(index);
  }

  // A failed "+1" has no new answer to go to: back to the last one, the field
  // just before the "+1" button in the Tab order.
  function appendOne() {
    focusAfter({ answer: pairs.length }, true, pairs.length - 1);
    onAppendOne();
  }

  function deleteOne(index: number) {
    if (pairs[index].answer.trim().length > 0) {
      setDeleteConfirmIndex(index);
    } else {
      focusAfter(focusAfterDelete(index, pairs.length - 1), false);
      onDeleteOne(index);
    }
  }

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

  function onAnswerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, index: number) {
    const action = questionShortcut(e);
    if (!action) return;
    // Swallowed even while busy or auto-repeating, so Ctrl+D never opens the
    // bookmark dialog. A held key acts once: a repeated Ctrl+D would delete
    // the next unanswered question that moves into this field.
    e.preventDefault();
    if (e.repeat || busy) return;
    if (action === 'replace') replaceOne(index);
    else if (action === 'regenerateAll') regenerateAll(index);
    else if (action === 'delete') deleteOne(index);
    else startEditing(index, pairs[index].question);
  }

  // Full-set loading skeletons (initial fetch or "different questions")
  if (loading) {
    return (
      <div ref={rootRef} className='mt-4 flex flex-col gap-3'>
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
        <div ref={rootRef} className='mt-4 flex items-center gap-2'>
          <p className='text-xs text-destructive'>{error}</p>
          <Button
            ref={retryRef}
            type='button'
            variant='ghost'
            size='sm'
            onClick={ask}
            className='touch-target'
          >
            {d.entry.questions.retry}
          </Button>
        </div>
      );
    }
    return (
      <div ref={rootRef} className='mt-4'>
        <Button
          ref={askRef}
          type='button'
          variant='outline'
          size='sm'
          onClick={ask}
          className='touch-target text-muted-foreground'
        >
          <Sparkles className='size-3.5' />
          {d.entry.questions.ask}
        </Button>
      </div>
    );
  }

  // Questions + answers (with per-slot regen). The small per-question buttons
  // and "regenerate all" are out of the Tab order (tabIndex -1): the keyboard
  // reaches them through the answer field's shortcuts, named in their titles.
  return (
    <div ref={rootRef} className='mt-4 flex flex-col gap-3'>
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
                // A blur is a click elsewhere: commit, but leave focus where it went.
                onBlur={commitEditing}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    focusAfter({ answer: idx }, false);
                    commitEditing();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    focusAfter({ answer: idx }, false);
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
                  tabIndex={-1}
                  onClick={() => startEditing(idx, pair.question)}
                  disabled={busy}
                  title={withShortcut(d.entry.questions.editQuestion, 'edit')}
                  aria-label={d.entry.questions.editQuestion}
                  className='touch-target text-muted-foreground/60'
                >
                  <Pencil className='size-3' />
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  tabIndex={-1}
                  onClick={() => replaceOne(idx)}
                  disabled={busy}
                  title={withShortcut(d.entry.questions.replaceQuestion, 'replace')}
                  aria-label={d.entry.questions.replaceQuestion}
                  className='touch-target text-muted-foreground/60'
                >
                  <RefreshCw className='size-3' />
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  tabIndex={-1}
                  onClick={() => deleteOne(idx)}
                  disabled={busy}
                  title={withShortcut(d.common.deleteQuestion, 'delete')}
                  aria-label={d.common.deleteQuestion}
                  className='touch-target text-muted-foreground/60 hover:text-destructive'
                >
                  <CircleMinus className='size-3' />
                </Button>
              </div>
            </div>
            )}
            <AnswerField
              ref={(el) => {
                answerRefs.current[idx] = el;
              }}
              value={pair.answer}
              onChange={(next) => onAnswerChange(idx, next)}
              onKeyDown={(e) => onAnswerKeyDown(e, idx)}
              placeholder={pair.placeholder}
              question={pair.question}
            />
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
          tabIndex={-1}
          onClick={() => regenerateAll(0)}
          disabled={busy}
          title={withShortcut(d.entry.questions.regenerateAll, 'regenerateAll')}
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
            onClick={appendOne}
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
        focusConfirm
        focusAfterConfirm={() => targetElement(deleteFocusRef.current)}
        onConfirm={() => {
          if (deleteConfirmIndex !== null) {
            const target = focusAfterDelete(deleteConfirmIndex, pairs.length - 1);
            // 'ask': see deleteFocusRef. The effect runs after the dialog is gone
            // (focus on the body) and the Ask button is mounted.
            if (target === 'ask') {
              deleteFocusRef.current = null;
              focusAfter(target, false);
            } else {
              deleteFocusRef.current = target;
            }
            onDeleteOne(deleteConfirmIndex);
            setDeleteConfirmIndex(null);
          }
        }}
      />
    </div>
  );
}
