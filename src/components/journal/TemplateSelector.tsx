'use client';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { EntryTemplate } from '@/db/queries/templates';
import { useI18n } from '@/i18n/provider';
import { LayoutTemplateIcon } from 'lucide-react';

interface Props {
  templates: EntryTemplate[];
  onSelect: (t: EntryTemplate) => void;
  disabled?: boolean;
}

export function TemplateSelector({ templates, onSelect, disabled }: Props) {
  const d = useI18n();
  if (templates.length === 0) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        type='button'
        disabled={disabled}
        className='inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50'
      >
        <LayoutTemplateIcon className='size-3' />
        {d.entry.templates.trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end'>
        {templates.map((t) => (
          <DropdownMenuItem key={t.id} onClick={() => onSelect(t)}>
            {t.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
