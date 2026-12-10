'use client';

import {
  createTemplateAction,
  deleteTemplateAction,
  updateTemplateAction,
} from '@/actions/templates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { EntryTemplate } from '@/db/queries/templates';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { actionFailure } from '@/lib/action-result';

const SCORE_COLORS: Record<number, string> = {
  1: 'bg-red-500 text-white border-red-500',
  2: 'bg-orange-500 text-white border-orange-500',
  3: 'bg-yellow-500 text-white border-yellow-500',
  4: 'bg-green-500 text-white border-green-500',
  5: 'bg-emerald-500 text-white border-emerald-500',
};

interface Props {
  templates: EntryTemplate[];
}

function ScoreRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
}) {
  return (
    <div className='flex items-center gap-2'>
      <Label className='text-xs text-muted-foreground w-12'>{label}</Label>
      <div className='flex gap-1'>
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type='button'
            onClick={() => onChange(value === s ? undefined : s)}
            className={cn(
              'size-6 cursor-pointer rounded-full border text-xs font-medium transition-all',
              value === s
                ? SCORE_COLORS[s]
                : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

interface TemplateFormProps {
  editing?: EntryTemplate;
  onDone: () => void;
}

function TemplateForm({ editing, onDone }: TemplateFormProps) {
  const d = useI18n();
  const isEdit = !!editing;
  const [mood, setMood] = useState<number | undefined>(editing?.default_mood ?? undefined);
  const [energy, setEnergy] = useState<number | undefined>(editing?.default_energy ?? undefined);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save(formData: FormData) {
    const fields = {
      name: String(formData.get('name') ?? ''),
      text: String(formData.get('text') ?? ''),
      default_mood: mood ?? null,
      default_energy: energy ?? null,
    };
    startTransition(async () => {
      const result = editing
        ? await updateTemplateAction({ id: editing.id, ...fields })
        : await createTemplateAction(fields);
      const failure = actionFailure(result, d.common.unexpectedError);
      setError(failure);
      if (!failure) onDone();
    });
  }

  return (
    <form
      action={save}
      className='space-y-3 rounded-lg border border-border bg-muted/10 p-4'
    >
      <div className='space-y-1'>
        <Label className='text-xs text-muted-foreground'>{d.settings.templates.nameLabel}</Label>
        <Input
          name='name'
          placeholder={d.settings.templates.namePlaceholder}
          required
          defaultValue={editing?.name ?? ''}
          className='h-8 text-sm'
        />
      </div>

      <div className='space-y-1'>
        <Label className='text-xs text-muted-foreground'>{d.settings.templates.textLabel}</Label>
        <Textarea
          name='text'
          placeholder={d.common.entryTextPlaceholder}
          defaultValue={editing?.text ?? ''}
          className='min-h-20 resize-none text-sm'
        />
      </div>

      <div className='flex gap-6'>
        <ScoreRow
          label={d.settings.templates.moodLabel}
          value={mood}
          onChange={setMood}
        />
        <ScoreRow
          label={d.settings.templates.energyLabel}
          value={energy}
          onChange={setEnergy}
        />
      </div>

      {error && <p className='text-xs text-destructive'>{error}</p>}

      <div className='flex gap-2'>
        <Button type='submit' size='sm' disabled={isPending}>
          {isPending
            ? d.common.saving
            : isEdit
              ? d.settings.templates.update
              : d.settings.templates.create}
        </Button>
        <Button type='button' variant='ghost' size='sm' onClick={onDone}>
          {d.common.cancel}
        </Button>
      </div>
    </form>
  );
}

export function TemplatesManager({ templates }: Props) {
  const d = useI18n();
  const [mode, setMode] = useState<'list' | 'create' | string>('list'); // string = editing id

  const editingTemplate = typeof mode === 'string' && mode !== 'list' && mode !== 'create'
    ? templates.find((t) => t.id === mode)
    : undefined;

  if (mode === 'create') {
    return <TemplateForm onDone={() => setMode('list')} />;
  }

  if (editingTemplate) {
    return <TemplateForm editing={editingTemplate} onDone={() => setMode('list')} />;
  }

  return (
    <div className='space-y-4'>
      {templates.length > 0 ? (
        <ul className='space-y-2'>
          {templates.map((t) => (
            <li
              key={t.id}
              className='flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3'
            >
              <div className='min-w-0 flex-1'>
                <p className='text-sm font-medium'>{t.name}</p>
                {t.text && (
                  <p className='mt-0.5 truncate text-xs text-muted-foreground'>{t.text}</p>
                )}
                {(t.default_mood || t.default_energy) && (
                  <p className='mt-1 text-xs text-muted-foreground'>
                    {d.settings.templates.defaults(t.default_mood, t.default_energy)}
                  </p>
                )}
              </div>
              <div className='flex items-center gap-0.5 shrink-0'>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon'
                  aria-label={d.common.edit}
                  className='size-7 text-muted-foreground hover:text-foreground'
                  onClick={() => setMode(t.id)}
                >
                  <PencilIcon className='size-3.5' />
                </Button>
                <form
                  action={async () => {
                    const failure = actionFailure(
                      await deleteTemplateAction({ id: t.id }),
                      d.common.unexpectedError,
                    );
                    if (failure) toast.error(failure);
                  }}
                >
                  <Button
                    type='submit'
                    variant='ghost'
                    size='icon'
                    aria-label={d.common.delete}
                    className='size-7 text-muted-foreground hover:text-destructive'
                  >
                    <Trash2Icon className='size-3.5' />
                  </Button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-sm text-muted-foreground'>{d.settings.templates.empty}</p>
      )}

      <Button variant='outline' size='sm' onClick={() => setMode('create')}>
        <PlusIcon className='size-3.5 mr-1.5' />
        {d.settings.templates.add}
      </Button>
    </div>
  );
}
