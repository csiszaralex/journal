'use server';

import { logAudit } from '@/db/queries/audit';
import { setLocale, setNumericSetting, setRegistrationEnabled } from '@/db/queries/settings';
import { LOCALES } from '@/i18n/locales';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { numericSettingInput } from '@/lib/numeric-setting';
import { authActionClient } from '@/lib/safe-action';
import { SUMMARY_GAP_DAYS } from '@/lib/summary-config';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

export const setRegistrationEnabledAction = authActionClient
  .inputSchema(z.object({ enabled: z.boolean() }))
  .action(async ({ parsedInput }) => {
    setRegistrationEnabled(parsedInput.enabled);
    revalidatePath('/settings');
    logAudit('settings.registration.toggle', { enabled: parsedInput.enabled });
  });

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

