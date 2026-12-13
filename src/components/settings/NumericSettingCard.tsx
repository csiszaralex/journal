'use client';

import { useTransition } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useI18n } from '@/i18n/provider';
import { SettingRow } from './SettingRow';
import { settingOptions, type NumericSetting } from '@/lib/numeric-setting';

/** A numeric setting's texts in `settings.ai`, read by key so the server page can pick one. */
type TextKey = 'historyEntries' | 'summaryGap';

interface Props {
  setting: NumericSetting;
  value: number;
  text: TextKey;
  /** The server action that stores the setting. */
  save: (input: { value: number }) => Promise<unknown>;
}

/** One numeric setting: its label, what it does, and a choice of every allowed value. */
export function NumericSettingCard({ setting, value, text, save }: Props) {
  const d = useI18n();
  const t = d.settings.ai[text];
  const [isPending, startTransition] = useTransition();

  function handleChange(next: number | null) {
    if (next === null || next === value) return;
    startTransition(async () => {
      await save({ value: next });
    });
  }

  return (
    <SettingRow label={t.label} description={t.description}>
      <Select value={value} onValueChange={handleChange} disabled={isPending}>
        <SelectTrigger aria-label={t.selectLabel}>
          <SelectValue>{(v: number | null) => t.value(v ?? value)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {settingOptions(setting).map((n) => (
            <SelectItem key={n} value={n}>
              {t.value(n)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SettingRow>
  );
}
