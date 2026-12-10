// An entry's tags and emotions as small colored badges, as the entry card and
// the version history both show them. No hooks, so a server page can use it.

import { Badge } from '@/components/ui/badge';
import type { EmotionSummary, TagSummary } from '@/db/queries/entries';
import { getContrastTextColor } from '@/lib/color';

function colored(color: string) {
  return { backgroundColor: color, color: getContrastTextColor(color) };
}

export function TaxonomyBadges({ tags, emotions }: { tags: TagSummary[]; emotions: EmotionSummary[] }) {
  return (
    <>
      {tags.map((tag) => (
        <Badge
          key={tag.id}
          variant='secondary'
          className='h-4 px-1.5 py-0 text-[10px]'
          style={colored(tag.color)}
        >
          {tag.display_name}
        </Badge>
      ))}
      {emotions.map((em) => (
        <Badge
          key={em.id}
          variant='secondary'
          className='h-4 gap-1 px-1.5 py-0 text-[10px]'
          style={colored(em.color)}
        >
          {em.emoji && <span className='emoji' aria-hidden>{em.emoji}</span>}
          {em.display_name}
        </Badge>
      ))}
    </>
  );
}
