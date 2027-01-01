'use server';

import { logAudit } from '@/db/queries/audit';
import { setBooleanSetting, setChoiceSetting, setLocale, setNumericSetting } from '@/db/queries/settings';
import { LOCALES } from '@/i18n/locales';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { AI_NOTES_ENABLED } from '@/lib/ai-notes-config';
import { DICTATION_CORRECTION, DICTATION_PREVIEW } from '@/lib/dictation/config';
import { numericSettingInput } from '@/lib/numeric-setting';
import { authActionClient } from '@/lib/safe-action';
import { SUMMARY_GAP_DAYS } from '@/lib/summary-config';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

export const setLocaleAction = authActionClient
  .inputSchema(z.object({ locale: z.enum(LOCALES) }))
  .action(async ({ parsedInput }) => {
    setLocale(parsedInput.locale);
    // Every page renders text, so every page is stale — revalidating the root
    // layout is the only honest scope here, not just '/settings'.
    revalidatePath('/', 'layout');
    logAudit('settings.locale.set', { locale: parsedInput.locale });
  });

export const setAiHistoryEntriesAction = authActionClient
  .inputSchema(numericSettingInput(AI_HISTORY_ENTRIES))
  .action(async ({ parsedInput: { value } }) => {
    setNumericSetting(AI_HISTORY_ENTRIES, value);
    revalidatePath('/settings');
    logAudit('settings.ai_history_entries.set', { entries: value });
  });

export const setSummaryGapDaysAction = authActionClient
  .inputSchema(numericSettingInput(SUMMARY_GAP_DAYS))
  .action(async ({ parsedInput: { value } }) => {
    setNumericSetting(SUMMARY_GAP_DAYS, value);
    revalidatePath('/settings');
    revalidatePath('/');
    logAudit('settings.summary_gap_days.set', { days: value });
  });

const booleanSettingInput = z.object({ on: z.boolean() });

export const setAiNotesEnabledAction = authActionClient
  .inputSchema(booleanSettingInput)
  .action(async ({ parsedInput: { on } }) => {
    setBooleanSetting(AI_NOTES_ENABLED, on);
    revalidatePath('/settings');
    // The profile page shows a hint while the switch is off.
    revalidatePath('/settings/profile');
    logAudit('settings.ai_notes_enabled.set', { on });
  });

export const setDictationCorrectionAction = authActionClient
  .inputSchema(booleanSettingInput)
  .action(async ({ parsedInput: { on } }) => {
    setBooleanSetting(DICTATION_CORRECTION, on);
    revalidatePath('/settings');
    logAudit('settings.dictation_correction.set', { on });
  });

export const setDictationPreviewAction = authActionClient
  .inputSchema(z.object({ mode: z.enum(DICTATION_PREVIEW.values) }))
  .action(async ({ parsedInput: { mode } }) => {
    setChoiceSetting(DICTATION_PREVIEW, mode);
    revalidatePath('/settings');
    logAudit('settings.dictation_preview.set', { mode });
  });
