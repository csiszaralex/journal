'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChipRemoveButton } from './ChipRemoveButton';

interface SortableChipProps {
  id: string;
  bg: string;
  fg: string;
  emoji?: string;
  onRemove: (e: React.MouseEvent) => void;
}

/**
 * A draggable chip: the name is the drag handle, the × beside it removes. The
 * two are separate elements so that neither a drag nor a stray tap on the name
 * can remove the chip.
 */
export function SortableChip({ id, bg, fg, emoji, onRemove }: SortableChipProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        backgroundColor: bg,
        color: fg,
      }}
      className='inline-flex select-none items-center rounded-md text-xs'
    >
      <span
        {...attributes}
        {...listeners}
        className='inline-flex cursor-grab items-center gap-1 py-0.5 pl-2 active:cursor-grabbing'
      >
        {emoji && (
          <span className='emoji' aria-hidden>
            {emoji}
          </span>
        )}
        {id}
      </span>
      <ChipRemoveButton name={id} onRemove={onRemove} />
    </div>
  );
}
