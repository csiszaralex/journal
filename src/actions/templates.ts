'use server';

import { logAudit } from '@/db/queries/audit';
import { createTemplate, deleteTemplate, updateTemplate } from '@/db/queries/templates';
import { getDict } from '@/i18n/request';
import { authActionClient } from '@/lib/safe-action';
import { makeTemplateSchema } from '@/lib/validation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

// The schemas are built per request so that their messages come out in the
// language of the person filling in the form.

export const createTemplateAction = authActionClient
  .inputSchema(async () => makeTemplateSchema(await getDict()))
  .action(async ({ parsedInput }) => {
    const created = createTemplate(parsedInput);
    revalidatePath('/settings');
    logAudit('template.create', { id: created.id, name: created.name });
  });

export const updateTemplateAction = authActionClient
  .inputSchema(async () => {
    const d = await getDict();
    return makeTemplateSchema(d).extend({
      id: z.string().min(1, d.errors.validation.missingTemplateId),
    });
  })
  .action(async ({ parsedInput: { id, ...data } }) => {
    updateTemplate(id, data);
    revalidatePath('/settings');
    logAudit('template.update', { id });
  });

export const deleteTemplateAction = authActionClient
  .inputSchema(z.object({ id: z.string().min(1) }))
  .action(async ({ parsedInput: { id } }) => {
    deleteTemplate(id);
    revalidatePath('/settings');
    logAudit('template.delete', { id });
  });
