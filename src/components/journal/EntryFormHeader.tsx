import type { ReactNode } from 'react';
import Link from 'next/link';
import { HistoryIcon } from 'lucide-react';
import type { EntryWithVersion } from '@/db/queries/entries';
import type { EntryTemplate } from '@/db/queries/templates';
import { useI18n } from '@/i18n/provider';
import { TemplateSelector } from './TemplateSelector';

/**
 * The entry form's top row: what the form is for, the version link of an
 * entry being edited or the template menu of a new one, and on the right
 * `children`, the date or period control.
 */
export function EntryFormHeader({
  entry,
  isSummary,
  templates,
  templatesDisabled,
  onApplyTemplate,
  children,
}: {
  entry: EntryWithVersion | undefined;
  isSummary: boolean;
  templates: EntryTemplate[];
  templatesDisabled?: boolean;
  onApplyTemplate: (template: EntryTemplate) => void;
  children: ReactNode;
}) {
  const d = useI18n();
  const heading = d.entry.form.heading;
  return (
    <div className='flex flex-wrap items-center justify-between gap-2'>
      <div className='flex items-center gap-1.5'>
        <span className='text-xs font-medium uppercase tracking-wider text-muted-foreground'>
          {isSummary
            ? entry
              ? heading.editSummary
              : heading.newSummary
            : entry
              ? heading.editEntry
              : heading.newEntry}
        </span>
        {entry ? (
          <Link
            href={`/entry/${entry.id}/history`}
            className='inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
          >
            <HistoryIcon className='size-3' />
            {d.common.versionLabel(entry.version.version_number)}
          </Link>
        ) : (
          <TemplateSelector templates={templates} onSelect={onApplyTemplate} disabled={templatesDisabled} />
        )}
      </div>
      {children}
    </div>
  );
}
