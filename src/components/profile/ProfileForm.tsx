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
import type { ProfileQaItem } from '@/db/queries/profile';
import { useI18n } from '@/i18n/provider';
import { PROFILE_ANSWER_MAX_LENGTH, PROFILE_BIO_MAX_LENGTH } from '@/lib/profile-config';
import { CircleMinus, Sparkles } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';

type Props = {
  initialBio: string;
  initialQaItems: ProfileQaItem[];
};

export function ProfileForm({ initialBio, initialQaItems }: Props) {
  const d = useI18n();
  const [bio, setBio] = useState(initialBio);
  const [qaItems, setQaItems] = useState(initialQaItems);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleBioBlur() {
    startTransition(async () => {
      await setProfileBioAction({ bio });
      toast.success(d.common.saved, { duration: 2000 });
    });
  }

  function handleAnswerChange(id: number, value: string) {
    setQaItems((prev) => prev.map((q) => (q.id === id ? { ...q, answer: value } : q)));
  }

  function handleAnswerBlur(id: number, answer: string) {
    startTransition(async () => {
      await updateProfileQaAnswerAction({ id, answer });
    });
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
    setQaItems((prev) => prev.filter((q) => q.id !== id));
    startTransition(async () => {
      await deleteProfileQaAction({ id });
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
        <h2 className='text-sm font-medium'>{d.profile.bio.heading}</h2>
        <Textarea
          rows={6}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          onBlur={handleBioBlur}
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
              onBlur={(e) => handleAnswerBlur(item.id, e.target.value)}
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

