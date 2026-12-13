import { createId } from '@paralleldrive/cuid2';
import { createHash } from 'node:crypto';
import { db } from '../client';
import { aiCalls, aiSystemPrompts } from '../schema';

/** A call to record: the row without its id, and the system prompt as text
 *  (stored once in ai_system_prompts and referred to by its hash). */
export type NewAiCall = Omit<typeof aiCalls.$inferInsert, 'id' | 'system_hash'> & { system: string | null };

export function recordAiCall({ system, ...row }: NewAiCall): void {
  db.transaction((tx) => {
    let systemHash: string | null = null;
    if (system !== null) {
      systemHash = createHash('sha256').update(system).digest('hex');
      tx.insert(aiSystemPrompts)
        .values({ hash: systemHash, text: system, created_at: Date.now() })
        .onConflictDoNothing()
        .run();
    }
    tx.insert(aiCalls)
      .values({ ...row, id: createId(), system_hash: systemHash })
      .run();
  });
}
