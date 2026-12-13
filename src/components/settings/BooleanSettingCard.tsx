'use client';

import { useTransition } from 'react';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n/provider';
import { SettingRow } from './SettingRow';

/** A switch setting's texts in `settings.dictation`, read by key so the server page can pick one. */
type TextKey = 'correction' | 'preview';

interface Props {
  value: boolean;
  text: TextKey;
  /** The server action that stores the setting. */
  save: (input: { on: boolean }) => Promise<unknown>;
}

/** One on/off setting: its label, what it does, and a switch. */
export function BooleanSettingCard({ value, text, save }: Props) {
  const d = useI18n();
  const t = d.settings.dictation[text];
  const [isPending, startTransition] = useTransition();

  function handleChange(next: boolean) {
    if (next === value) return;
    startTransition(async () => {
      await save({ on: next });
    });
  }

  return (
    <SettingRow label={t.label} description={t.description}>
      <Switch checked={value} onCheckedChange={handleChange} disabled={isPending} aria-label={t.label} />
    </SettingRow>
  );
}
