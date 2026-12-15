'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import type { Dictionary } from '@/i18n/en';
import { useI18n } from '@/i18n/provider';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useDictationBusy } from './dictation/DictationProvider';
import { ENTRY_SHORTCUTS } from './entry-keys';

function isInInput(e: KeyboardEvent) {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

/**
 * The keys that work inside the entry form, with the labels of the buttons
 * they press. Shared by this dialog and the settings panel
 * (KeyboardShortcutsCollapsible). The keys come from ENTRY_SHORTCUTS, so the
 * lists cannot drift from the handlers. Ctrl+Enter is the form's save, handled
 * in EntryForm, so it is not in that table.
 */
export function writingShortcutList(d: Dictionary): { keys: string[]; description: string }[] {
  const labels: Record<(typeof ENTRY_SHORTCUTS)[number]['action'], string> = {
    replace: d.entry.questions.replaceQuestion,
    regenerateAll: d.entry.questions.regenerateAll,
    delete: d.common.deleteQuestion,
    edit: d.entry.questions.editQuestion,
    dictate: d.dictation.start,
  };
  return [
    { keys: ['Ctrl', 'Enter'], description: d.settings.shortcuts.saveEntry },
    ...ENTRY_SHORTCUTS.map((s) => ({ keys: [...s.keys], description: labels[s.action] })),
  ];
}

function ShortcutList({ items }: { items: { keys: string[]; description: string }[] }) {
  return (
    <div className='space-y-1'>
      {items.map((s) => (
        <div key={s.keys.join('+')} className='flex items-center justify-between py-1.5'>
          <span className='text-sm text-muted-foreground'>{s.description}</span>
          <KbdGroup>
            {s.keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </KbdGroup>
        </div>
      ))}
    </div>
  );
}

export function KeyboardShortcuts() {
  const d = useI18n();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Navigating away would unmount a field that is dictating and lose the recording.
  const dictating = useDictationBusy();
  const canNavigate = (e: KeyboardEvent) => !isInInput(e) && !dictating;

  // Built here rather than at module scope: the descriptions come from the
  // dictionary, which is a hook away.
  const shortcuts = [
    { keys: ['h'], description: d.nav.shortcuts.goToToday },
    { keys: ['c'], description: d.nav.shortcuts.goToCalendar },
    { keys: ['s'], description: d.nav.shortcuts.goToSearch },
    { keys: ['t'], description: d.nav.shortcuts.goToStats },
    { keys: ['d'], description: d.nav.shortcuts.goToDevices },
    { keys: ['p'], description: d.nav.shortcuts.goToSettings },
    { keys: ['?'], description: d.nav.shortcuts.showHelp },
  ];

  const writingShortcuts = writingShortcutList(d);

  useHotkey('?', (e) => { if (!isInInput(e)) setOpen((o) => !o); });
  useHotkey('H', (e) => { if (canNavigate(e)) router.push('/'); });
  useHotkey('C', (e) => { if (canNavigate(e)) router.push('/calendar'); });
  useHotkey('S', (e) => { if (canNavigate(e)) router.push('/search'); });
  useHotkey('T', (e) => { if (canNavigate(e)) router.push('/stats'); });
  useHotkey('D', (e) => { if (canNavigate(e)) router.push('/settings/devices'); });
  useHotkey('P', (e) => { if (canNavigate(e)) router.push('/settings'); });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className='max-w-sm'>
        <DialogHeader>
          <DialogTitle>{d.nav.shortcuts.title}</DialogTitle>
        </DialogHeader>
        <ShortcutList items={shortcuts} />
        <h3 className='text-sm font-medium'>{d.nav.shortcuts.writingTitle}</h3>
        <ShortcutList items={writingShortcuts} />
      </DialogContent>
    </Dialog>
  );
}
