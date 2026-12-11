'use client';

import { useI18n } from '@/i18n/provider';
import { XIcon } from 'lucide-react';

/**
 * The × at the end of a tag or emotion chip, the only part of a chip that
 * removes it. It takes the chip's colour from its parent and fills the chip's
 * height, so the hit area is the whole right end of the chip.
 */
export function ChipRemoveButton({
  name,
  onRemove,
}: {
  name: string;
  onRemove: (e: React.MouseEvent) => void;
}) {
  const d = useI18n();
  return (
    <button
      type='button'
      onClick={onRemove}
      aria-label={d.entry.pickers.remove(name)}
      className='inline-flex cursor-pointer items-center self-stretch rounded-r-md pl-1 pr-1.5 opacity-70 transition-opacity hover:opacity-100'
    >
      <XIcon className='size-3' aria-hidden />
    </button>
  );
}
