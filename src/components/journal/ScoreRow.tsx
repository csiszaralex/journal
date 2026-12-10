import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

const SCORE_COLORS: Record<number, string> = {
  1: 'bg-red-500 text-white border-red-500',
  2: 'bg-orange-500 text-white border-orange-500',
  3: 'bg-yellow-500 text-white border-yellow-500',
  4: 'bg-green-500 text-white border-green-500',
  5: 'bg-emerald-500 text-white border-emerald-500',
};

/**
 * A 1–5 score picker (mood, energy) with its label. Clicking the chosen score
 * again clears it. `compact` is the smaller variant of the template editor;
 * `labelClassName` sets the label's width, so that rows stacked under each
 * other line up.
 */
export function ScoreRow({
  label,
  value,
  onChange,
  compact = false,
  labelClassName,
}: {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  compact?: boolean;
  labelClassName?: string;
}) {
  return (
    <div className={cn('flex items-center', compact ? 'gap-2' : 'gap-3')}>
      <Label className={cn('text-xs text-muted-foreground', labelClassName)}>{label}</Label>
      <div className={cn('flex', compact ? 'gap-1' : 'gap-1.5')}>
        {[1, 2, 3, 4, 5].map((s) => (
          <button
            key={s}
            type='button'
            onClick={() => onChange(value === s ? undefined : s)}
            className={cn(
              'cursor-pointer rounded-full border text-xs font-medium transition-all',
              compact ? 'size-6' : 'size-7',
              value === s ? SCORE_COLORS[s] : 'border-border text-muted-foreground hover:bg-muted',
            )}
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
