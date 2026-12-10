"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDict } from "@/i18n/request";
import { ActionError, authActionClient } from "@/lib/safe-action";
import { getCurrentSessionToken } from "@/lib/session-token";
import { logAudit } from "@/db/queries/audit";
import {
  deleteSession,
  renameSession,
  resolveSessionToken,
} from "@/db/queries/sessions";

// Sessions are named by their handle (sessionHandle), never by the token.
const handleSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const renameSessionAction = authActionClient
  .inputSchema(
    z.object({
      handle: handleSchema,
      name: z.string().trim().min(1).max(60),
    }),
  )
  .action(async ({ parsedInput, ctx }) => {
    const token = resolveSessionToken(parsedInput.handle, ctx.userId);
    if (!token || !renameSession(token, ctx.userId, parsedInput.name)) {
      throw new ActionError((await getDict()).errors.action.sessionNotFound);
    }
    logAudit("auth.session.rename", { user_id: ctx.userId });
    revalidatePath("/settings/sessions");
  });

export const deleteSessionAction = authActionClient
  .inputSchema(z.object({ handle: handleSchema }))
  .action(async ({ parsedInput, ctx }) => {
    const d = await getDict();
    const token = resolveSessionToken(parsedInput.handle, ctx.userId);
    if (!token) throw new ActionError(d.errors.action.sessionNotFound);
    if (token === (await getCurrentSessionToken())) {
      throw new ActionError(d.sessions.active.revokeDisabledTitle);
    }
    if (!deleteSession(token, ctx.userId)) {
      throw new ActionError(d.errors.action.sessionNotFound);
    }
    logAudit("auth.session.revoke", { user_id: ctx.userId });
    revalidatePath("/settings/sessions");
  });
