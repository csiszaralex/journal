export const dynamic = 'force-dynamic';

import { requirePageSession } from '@/lib/auth';
import { ExportButtons } from '@/components/journal/ExportButtons';
import { TemplatesManager } from '@/components/journal/TemplatesManager';
import { InstallAppCollapsible } from '@/components/settings/InstallAppCollapsible';
import { KeyboardShortcutsCollapsible } from '@/components/settings/KeyboardShortcutsCollapsible';
import { LocaleCard } from '@/components/settings/LocaleCard';
import { SettingsCard } from '@/components/settings/SettingsCard';
import { BooleanSettingCard } from '@/components/settings/BooleanSettingCard';
import { ChoiceSettingCard } from '@/components/settings/ChoiceSettingCard';
import { NumericSettingCard } from '@/components/settings/NumericSettingCard';
import { ThemeCard } from '@/components/settings/ThemeCard';
import {
  setAiHistoryEntriesAction,
  setAiNotesEnabledAction,
  setDictationCorrectionAction,
  setDictationPreviewAction,
  setSummaryGapDaysAction,
} from '@/actions/settings';
import { getBooleanSetting, getChoiceSetting, getNumericSetting } from '@/db/queries/settings';
import { AI_HISTORY_ENTRIES } from '@/lib/ai/history-config';
import { AI_NOTES_ENABLED } from '@/lib/ai-notes-config';
import { DICTATION_CORRECTION, DICTATION_PREVIEW } from '@/lib/dictation/config';
import { SUMMARY_GAP_DAYS } from '@/lib/summary-config';
import { listTemplates } from '@/db/queries/templates';
import { getDict, getLocale } from '@/i18n/request';

export default async function SettingsPage() {
  await requirePageSession();
  const d = await getDict();
  const locale = await getLocale();
  const templates = listTemplates();

  return (
    <div className='space-y-10'>
      <h1 className='text-xl font-semibold tracking-tight'>{d.settings.title}</h1>

      <div className='grid grid-cols-3 sm:grid-cols-6 gap-2'>
        <ThemeCard />
        <LocaleCard locale={locale} />
        <SettingsCard emoji='🔑' label={d.settings.cards.sessions} href='/settings/sessions' />
        <SettingsCard emoji='🔔' label={d.settings.cards.devices} href='/settings/devices' />
        <SettingsCard emoji='👤' label={d.settings.cards.profile} href='/settings/profile' />
        <SettingsCard emoji='🏷️' label={d.settings.cards.tags} href='/settings/tags' />
        <SettingsCard emoji='🎨' label={d.settings.cards.categories} href='/settings/categories' />
        <SettingsCard emoji='📋' label={d.settings.cards.auditLog} href='/settings/audit-log' />
        <SettingsCard emoji='🤖' label={d.settings.cards.aiLog} href='/settings/ai-log' />
        <SettingsCard emoji='🎙️' label={d.settings.cards.recordings} href='/settings/recordings' />
      </div>

      <section className='space-y-3'>
        <h2 className='text-sm font-medium'>{d.settings.sections.templates}</h2>
        <TemplatesManager templates={templates} />
      </section>

      <section className='space-y-3'>
        <h2 className='text-sm font-medium'>{d.settings.sections.ai}</h2>
        <NumericSettingCard
          setting={AI_HISTORY_ENTRIES}
          value={getNumericSetting(AI_HISTORY_ENTRIES)}
          text='historyEntries'
          save={setAiHistoryEntriesAction}
        />
        <NumericSettingCard
          setting={SUMMARY_GAP_DAYS}
          value={getNumericSetting(SUMMARY_GAP_DAYS)}
          text='summaryGap'
          save={setSummaryGapDaysAction}
        />
        <BooleanSettingCard
          value={getBooleanSetting(AI_NOTES_ENABLED)}
          text={d.settings.aiNotes}
          save={setAiNotesEnabledAction}
        />
      </section>

      <section className='space-y-3'>
        <h2 className='text-sm font-medium'>{d.settings.sections.dictation}</h2>
        <BooleanSettingCard
          value={getBooleanSetting(DICTATION_CORRECTION)}
          text={d.settings.dictation.correction}
          save={setDictationCorrectionAction}
        />
        <ChoiceSettingCard
          setting={DICTATION_PREVIEW}
          value={getChoiceSetting(DICTATION_PREVIEW)}
          text={d.settings.dictation.preview}
          save={setDictationPreviewAction}
        />
      </section>

      <section>
        <KeyboardShortcutsCollapsible />
      </section>

      <section>
        <InstallAppCollapsible />
      </section>

      <section className='space-y-3'>
        <h2 className='text-sm font-medium'>{d.settings.sections.export}</h2>
        <ExportButtons />
      </section>
    </div>
  );
}

