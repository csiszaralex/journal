'use client';

import { addProfileFactAction, deleteProfileFactAction, updateProfileFactAction } from '@/actions/profile';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { ProfileFact } from '@/db/queries/profile';
import { useI18n } from '@/i18n/provider';
import { attemptAction } from '@/lib/action-result';
import { PROFILE_FACT_MAX_LENGTH } from '@/lib/profile-config';
import { CircleMinus } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';
import { toast } from 'sonner';

/**
 * The user's own short facts: add, edit in place (saved on blur) and delete.
 * Unlike the bio and the answers, a fact saves on blur or Enter only, not while
 * typing: a half-typed fact would otherwise become a version of its own.
 */
export function ProfileFacts({ initialFacts }: { initialFacts: ProfileFact[] }) {
  const d = useI18n();
  const [facts, setFacts] = useState(initialFacts);
  const [draft, setDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ProfileFact | null>(null);
  const [isPending, startTransition] = useTransition();
  // What the server last accepted per fact, so a blur without a change sends
  // nothing and a refused edit goes back to it.
  const saved = useRef(new Map(initialFacts.map((f) => [f.id, f.text])));

  // A fact that appeared on the server without this component adding it (an AI
  // note moved to the facts) arrives as a new `initialFacts` after the page is
  // revalidated. Facts already shown, or in the previous list, are left alone:
  // the first may hold an edit, the second may be one the user just deleted.
  const [seenInitial, setSeenInitial] = useState(initialFacts);
  if (initialFacts !== seenInitial) {
    setSeenInitial(initialFacts);
    const known = new Set([...facts, ...seenInitial].map((f) => f.id));
    const arrived = initialFacts.filter((f) => !known.has(f.id));
    if (arrived.length > 0) {
      setFacts((prev) => {
        const have = new Set(prev.map((f) => f.id));
        return [...prev, ...arrived.filter((f) => !have.has(f.id))].sort((a, b) => a.position - b.position);
      });
    }
  }

  function handleAdd() {
    const text = draft.trim();
    if (text === '' || isPending) return;
    startTransition(async () => {
      let added: ProfileFact | undefined;
      const failure = await attemptAction(async () => {
        const result = await addProfileFactAction({ text });
        added = result?.data;
        return result;
      }, d.common);
      if (failure || !added) {
        toast.error(failure ?? d.common.unexpectedError);
        return;
      }
      const fact = added;
      saved.current.set(fact.id, fact.text);
      setFacts((prev) => (prev.some((f) => f.id === fact.id) ? prev : [...prev, fact]));
      setDraft('');
    });
  }

  async function handleSave(id: number, value: string) {
    const text = value.trim();
    const last = saved.current.get(id) ?? initialFacts.find((f) => f.id === id)?.text ?? '';
    const show = (shown: string) => setFacts((prev) => prev.map((f) => (f.id === id ? { ...f, text: shown } : f)));
    if (text === last) {
      show(last);
      return;
    }
    const failure = await attemptAction(() => updateProfileFactAction({ id, text }), d.common);
    if (failure) {
      toast.error(failure);
      show(last);
      return;
    }
    saved.current.set(id, text);
    show(text);
  }

  function handleDelete(fact: ProfileFact) {
    setFacts((prev) => prev.filter((f) => f.id !== fact.id));
    startTransition(async () => {
      const failure = await attemptAction(() => deleteProfileFactAction({ id: fact.id }), d.common);
      if (failure) {
        // The fact is still on the server, so it comes back on screen.
        setFacts((prev) =>
          prev.some((f) => f.id === fact.id) ? prev : [...prev, fact].sort((a, b) => a.position - b.position),
        );
        toast.error(failure);
      }
    });
  }

  function editFact(id: number, value: string) {
    setFacts((prev) => prev.map((f) => (f.id === id ? { ...f, text: value } : f)));
  }

  return (
    <div className='space-y-3'>
      <h2 className='text-sm font-medium'>{d.profile.facts.heading}</h2>

      {facts.map((fact) => (
        <div key={fact.id} className='flex items-center gap-2'>
          <Input
            value={fact.text}
            onChange={(e) => editFact(fact.id, e.target.value)}
            onBlur={(e) => void handleSave(fact.id, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
            maxLength={PROFILE_FACT_MAX_LENGTH}
          />
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            onClick={() => setDeleteTarget(fact)}
            className='shrink-0 text-muted-foreground/60 hover:text-destructive'
            aria-label={d.profile.facts.delete}
          >
            <CircleMinus className='size-3' />
          </Button>
        </div>
      ))}

      <div className='flex items-center gap-2'>
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
          }}
          placeholder={d.profile.facts.placeholder}
          maxLength={PROFILE_FACT_MAX_LENGTH}
        />
        <Button
          type='button'
          variant='outline'
          size='sm'
          onClick={handleAdd}
          disabled={isPending || draft.trim() === ''}
        >
          {d.profile.facts.add}
        </Button>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={d.profile.facts.deleteTitle}
        description={d.profile.facts.deleteDescription}
        confirmLabel={d.common.delete}
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
