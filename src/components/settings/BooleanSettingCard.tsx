'use client';

import { useTransition } from 'react';
import { Switch } from '@/components/ui/switch';
import { SettingRow } from './SettingRow';

interface Props {
  value: boolean;
  /** The setting's label and description, e.g. `d.settings.dictation.correction`. */
  text: { label: string; description: string };
  /** The server action that stores the setting. */
  save: (input: { on: boolean }) => Promise<unknown>;
}

/** One on/off setting: its label, what it does, and a switch. */
export function BooleanSettingCard({ value, text, save }: Props) {
  const [isPending, startTransition] = useTransition();

  function handleChange(next: boolean) {
    if (next === value) return;
    startTransition(async () => {
      await save({ on: next });
    });
  }

  return (
    <SettingRow label={text.label} description={text.description}>
      <Switch checked={value} onCheckedChange={handleChange} disabled={isPending} aria-label={text.label} />
    </SettingRow>
  );
}
