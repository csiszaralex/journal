import { getOrCreateTag } from '@/db/queries/tags';
import { getOrCreateEmotion } from '@/db/queries/emotions';

// The names arrive already checked by the entry schema (taxonomyNamesField in
// `@/lib/validation`); a missing tag or emotion is created on the spot.

export function resolveTagIds(names: string[]): string[] {
  return names.map((n) => getOrCreateTag(n).id);
}

export function resolveEmotionIds(names: string[]): string[] {
  return names.map((n) => getOrCreateEmotion(n).id);
}
