'use client';

import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  appendProfileQaAction,
  deleteProfileQaAction,
  setProfileBioAction,
  updateProfileQaAnswerAction,
} from '@/actions/profile';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ProfileFacts } from '@/components/profile/ProfileFacts';
import type { ProfileFact, ProfileQaItem } from '@/db/queries/profile';
import { useI18n } from '@/i18n/provider';
import { PROFILE_ANSWER_MAX_LENGTH, PROFILE_BIO_MAX_LENGTH } from '@/lib/profile-config';
import { attemptAction } from '@/lib/action-result';
import { CircleMinus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

/** How long typing has to pause before a field saves itself. */
const AUTOSAVE_DELAY_MS = 1500;

/** A saved field: the bio, or a question's id for its answer. */
type FieldKey = 'bio' | number;

type Props = {
  initialBio: string;
  initialQaItems: ProfileQaItem[];
  initialFacts: ProfileFact[];
};

export function ProfileForm({ initialBio, initialQaItems, initialFacts }: Props) {
  const d = useI18n();
  const [bio, setBio] = useState(initialBio);
  const [qaItems, setQaItems] = useState(initialQaItems);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');

  // Every field saves itself: AUTOSAVE_DELAY_MS after typing stops, at once on
  // blur, and on leaving the page. `saved` holds what the server last
  // accepted per field, so a blur without a change sends nothing, and a failed
  // save leaves the field dirty for the next attempt.
  const saved = useRef(
    new Map<FieldKey, string>([
      ['bio', initialBio],
      ...initialQaItems.map((q): [FieldKey, string] => [q.id, q.answer ?? '']),
    ]),
  );
  const pending = useRef(new Map<FieldKey, { value: string; timer: ReturnType<typeof setTimeout> }>());
  const inFlight = useRef(0);

  const saveField = useCallback(
    async (key: FieldKey, value: string) => {
      const entry = pending.current.get(key);
      if (entry) {
        clearTimeout(entry.timer);
        pending.current.delete(key);
      }
      if ((saved.current.get(key) ?? '') === value) return;

      inFlight.current += 1;
      setSaveStatus('saving');
      const failure = await attemptAction(
        () =>
          key === 'bio'
            ? setProfileBioAction({ bio: value })
            : updateProfileQaAnswerAction({ id: key, answer: value }),
        d.common,
      );
      inFlight.current -= 1;
      if (failure) {
        toast.error(failure);
      } else {
        saved.current.set(key, value);
      }
      if (inFlight.current === 0) setSaveStatus(failure ? 'idle' : 'saved');
    },
    [d],
  );

  function scheduleSave(key: FieldKey, value: string) {
    const entry = pending.current.get(key);
    if (entry) clearTimeout(entry.timer);
    pending.current.set(key, {
      value,
      timer: setTimeout(() => void saveField(key, value), AUTOSAVE_DELAY_MS),
    });
  }

  // Leaving the page within the delay still saves what was typed.
  useEffect(() => {
    const queue = pending.current;
    return () => {
      for (const [key, { value }] of queue) void saveField(key, value);
    };
  }, [saveField]);

  function handleBioChange(value: string) {
    setBio(value);
    scheduleSave('bio', value);
  }

  function handleAnswerChange(id: number, value: string) {
    setQaItems((prev) => prev.map((q) => (q.id === id ? { ...q, answer: value } : q)));
    scheduleSave(id, value);
  }

  async function handleGenerateQuestions() {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/profile-questions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const data = (await res.json()) as { questions?: string[]; error?: string };
      if (!res.ok) {
        setAiError(data.error ?? d.common.unexpectedError);
        return;
      }
      const newQuestions = data.questions ?? [];
      if (newQuestions.length === 0) return;
      startTransition(async () => {
        const result = await appendProfileQaAction({ questions: newQuestions });
        if (result?.data) {
          setQaItems(result.data);
        } else {
          setAiError(d.common.unexpectedError);
        }
      });
    } catch {
      setAiError(d.common.networkError);
    } finally {
      setAiLoading(false);
    }
  }

  function handleDeleteRequest(id: number) {
    const item = qaItems.find((q) => q.id === id);
    if (item?.answer && item.answer.trim().length > 0) {
      setDeleteTarget(id);
    } else {
      executeDelete(id);
    }
  }

  function executeDelete(id: number) {
    const entry = pending.current.get(id);
    if (entry) {
      clearTimeout(entry.timer);
      pending.current.delete(id);
    }
    const index = qaItems.findIndex((q) => q.id === id);
    const removed = qaItems[index];
    setQaItems((prev) => prev.filter((q) => q.id !== id));
    startTransition(async () => {
      const failure = await attemptAction(() => deleteProfileQaAction({ id }), d.common);
      if (failure) {
        // The question is still on the server, so it comes back on screen.
        if (removed) {
          setQaItems((prev) =>
            prev.some((q) => q.id === id) ? prev : [...prev.slice(0, index), removed, ...prev.slice(index)],
          );
        }
        toast.error(failure);
      }
    });
  }

  function handleDeleteConfirm() {
    if (deleteTarget === null) return;
    const id = deleteTarget;
    setDeleteTarget(null);
    executeDelete(id);
  }

  return (
    <div className='space-y-8'>
      {/* Bio */}
      <div className='space-y-2'>
        <div className='flex items-baseline justify-between gap-2'>
          <h2 className='text-sm font-medium'>{d.profile.bio.heading}</h2>
          <p role='status' className='text-xs text-muted-foreground'>
            {saveStatus === 'saving' ? d.common.saving : saveStatus === 'saved' ? d.common.saved : null}
          </p>
        </div>
        <Textarea
          rows={6}
          value={bio}
          onChange={(e) => handleBioChange(e.target.value)}
          onBlur={() => void saveField('bio', bio)}
          placeholder={d.profile.bio.placeholder}
          className='resize-y'
          maxLength={PROFILE_BIO_MAX_LENGTH}
        />
      </div>

      {/* Q&A */}
      <div className='space-y-3'>
        <h2 className='text-sm font-medium'>{d.profile.qa.heading}</h2>

        {qaItems.map((item) => (
          <div key={item.id} className='flex flex-col gap-1.5'>
            <div className='flex items-start justify-between gap-2'>
              <p className='text-sm text-muted-foreground'>{item.question}</p>
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                onClick={() => handleDeleteRequest(item.id)}
                className='shrink-0 text-muted-foreground/60 hover:text-destructive'
                aria-label={d.common.deleteQuestion}
              >
                <CircleMinus className='size-3' />
              </Button>
            </div>
            <Textarea
              rows={2}
              value={item.answer ?? ''}
              onChange={(e) => handleAnswerChange(item.id, e.target.value)}
              onBlur={(e) => void saveField(item.id, e.target.value)}
              placeholder={d.profile.qa.answerPlaceholder}
              maxLength={PROFILE_ANSWER_MAX_LENGTH}
              className='resize-y'
            />
          </div>
        ))}

        {aiError && <p className='text-xs text-destructive'>{aiError}</p>}

        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={handleGenerateQuestions}
          disabled={aiLoading || isPending}
          className='text-muted-foreground'
        >
          <Sparkles className='size-3.5' />
          {aiLoading ? d.common.generating : d.profile.qa.generate}
        </Button>
      </div>

      {/* The user's own facts */}
      <ProfileFacts initialFacts={initialFacts} />

      {/* Delete confirmation dialog */}
      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={d.common.deleteQuestionTitle}
        description={d.common.deleteQuestionDescription}
        confirmLabel={d.common.delete}
        onConfirm={handleDeleteConfirm}
      />
    </div>
  );
}

