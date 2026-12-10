'use server';

import { logAudit } from '@/db/queries/audit';
import { getEntryDates, rollbackToVersion, softDeleteEntry } from '@/db/queries/entries';
import { authActionClient } from '@/lib/safe-action';
import { ISO_MONTH_PATTERN, monthRangeISO } from '@/lib/date';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

// Entry writes go through POST /api/sync (see EntryForm), which the service
// worker can also replay offline. The actions below cover what the form does
// not: deletion, rollback, and the date-picker lookup.

export const softDeleteEntryAction = authActionClient
  .inputSchema(z.object({ id: z.string().min(1) }))
  .action(async ({ parsedInput: { id } }) => {
    softDeleteEntry(id);
    logAudit('entry.delete', { entry_id: id });
    revalidatePath('/');
  });

export const rollbackVersionAction = authActionClient
  .inputSchema(z.object({ entryId: z.string().min(1), versionNumber: z.number().int().min(1) }))
  .action(async ({ parsedInput: { entryId, versionNumber } }) => {
    rollbackToVersion(entryId, versionNumber);
    logAudit('entry.rollback', { entry_id: entryId, version: versionNumber });
    revalidatePath(`/entry/${entryId}`);
    revalidatePath(`/entry/${entryId}/history`);
  });

/**
 * Returns the dates (yyyy-MM-dd) that have a saved entry within the given month
 * ("YYYY-MM"). Used by the entry form's date picker to mark filled days.
 */
export const getEntryDatesAction = authActionClient
  .inputSchema(z.object({ month: z.string().regex(ISO_MONTH_PATTERN) }))
  .action(async ({ parsedInput }) => {
    const { from, to } = monthRangeISO(parsedInput.month);
    return getEntryDates(from, to);
  });

