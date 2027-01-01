import { AppNav } from '@/components/journal/AppNav';
import { DictationProvider } from '@/components/journal/dictation/DictationProvider';
import { InactivityTimer } from '@/components/journal/InactivityTimer';
import { KeyboardShortcuts } from '@/components/journal/KeyboardShortcuts';
import { OfflineIndicator } from '@/components/journal/OfflineIndicator';
import { QueryProvider } from '@/components/query-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getBooleanSetting, getChoiceSetting } from '@/db/queries/settings';
import { env } from '@/env';
import { I18nProvider } from '@/i18n/provider';
import { getLocale } from '@/i18n/request';
import { requirePageSession } from '@/lib/auth';
import { DICTATION_CORRECTION, DICTATION_PREVIEW } from '@/lib/dictation/config';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await requirePageSession();

  const locale = await getLocale();

  return (
    <I18nProvider locale={locale}>
      <QueryProvider>
        {/* Only the boolean crosses to the browser, never the key itself. */}
        <DictationProvider
          enabled={Boolean(env.ELEVENLABS_API_KEY)}
          preview={getChoiceSetting(DICTATION_PREVIEW)}
          correction={getBooleanSetting(DICTATION_CORRECTION)}
        >
          <TooltipProvider>
            <AppNav />
            <div className='flex-1'>
              <div className='mx-auto max-w-2xl space-y-6 px-4 py-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] sm:pb-4'>
                {children}
              </div>
            </div>
            <KeyboardShortcuts />
            <InactivityTimer />
            <OfflineIndicator />
          </TooltipProvider>
        </DictationProvider>
      </QueryProvider>
    </I18nProvider>
  );
}

export const dynamic = 'force-dynamic';
