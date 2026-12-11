'use client';

import { SettingsCard } from '@/components/settings/SettingsCard';
import { useIsClient } from '@/hooks/use-is-client';
import { useI18n } from '@/i18n/provider';
import { useTheme } from 'next-themes';

/** The order a press steps through, and each setting's emoji. */
const THEMES = ['system', 'light', 'dark'] as const;
type ThemeSetting = (typeof THEMES)[number];
const EMOJI: Record<ThemeSetting, string> = { system: '🌓', light: '☀️', dark: '🌙' };

function isThemeSetting(value: string | undefined): value is ThemeSetting {
  return (THEMES as readonly string[]).includes(value ?? '');
}

export function ThemeCard() {
  const d = useI18n();
  const isClient = useIsClient();
  const { theme, setTheme } = useTheme();

  // The stored choice is only readable in the browser; the server render and
  // an unknown stored value both show the default.
  const current: ThemeSetting = isClient && isThemeSetting(theme) ? theme : 'system';
  const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];

  return (
    <SettingsCard emoji={EMOJI[current]} label={d.settings.theme[current]} onClick={() => setTheme(next)} />
  );
}
