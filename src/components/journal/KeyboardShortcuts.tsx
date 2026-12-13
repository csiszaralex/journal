'use client';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Kbd, KbdGroup } from '@/components/ui/kbd';
import { useI18n } from '@/i18n/provider';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useDictationBusy } from './dictation/DictationProvider';

function isInInput(e: KeyboardEvent) {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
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
        <div className='space-y-1'>
          {shortcuts.map((s) => (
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
      </DialogContent>
    </Dialog>
  );
}
