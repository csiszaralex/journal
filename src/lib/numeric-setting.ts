// A whole-number setting the person picks in Settings. Each one is described
// once (see AI_HISTORY_ENTRIES, SUMMARY_GAP_DAYS) and every layer reads that
// description: the stored row, the action's check and the card's choices.
// Free of server imports, so the settings cards can use it.

import { z } from 'zod';

export type NumericSetting = {
  /** Its row in app_settings. */
  key: string;
  default: number;
  min: number;
  max: number;
};

/** The nearest whole number the setting allows. */
export function clampSetting(setting: NumericSetting, n: number): number {
  return Math.min(setting.max, Math.max(setting.min, Math.round(n)));
}

/** Every value the setting allows, smallest first. */
export function settingOptions(setting: NumericSetting): number[] {
  return Array.from({ length: setting.max - setting.min + 1 }, (_, i) => setting.min + i);
}

/** The input of the action that stores the setting. */
export function numericSettingInput(setting: NumericSetting) {
  return z.object({ value: z.number().int().min(setting.min).max(setting.max) });
}
