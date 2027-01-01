'use client';

import { useTransition } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ChoiceSetting } from '@/lib/choice-setting';
import { SettingRow } from './SettingRow';

interface Props<V extends string> {
  setting: ChoiceSetting<V>;
  value: V;
  /** The setting's label, description and one name per choice, e.g. `d.settings.dictation.preview`. */
  text: { label: string; description: string; options: Record<V, string> };
  /** The server action that stores the setting. */
  save: (input: { mode: V }) => Promise<unknown>;
}

/** One setting with a few choices: its label, what it does, and a select. */
export function ChoiceSettingCard<V extends string>({ setting, value, text, save }: Props<V>) {
  const [isPending, startTransition] = useTransition();

  function handleChange(next: V | null) {
    if (next === null || next === value) return;
    startTransition(async () => {
      await save({ mode: next });
    });
  }

  return (
    <SettingRow label={text.label} description={text.description}>
      <Select value={value} onValueChange={handleChange} disabled={isPending}>
        <SelectTrigger aria-label={text.label}>
          <SelectValue>{(v: V | null) => text.options[v ?? value]}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {setting.values.map((v) => (
            <SelectItem key={v} value={v}>
              {text.options[v]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}
