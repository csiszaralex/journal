import { Label } from '@/components/ui/label';
import { useI18n } from '@/i18n/provider';
import { cn } from '@/lib/utils';
import { useId } from 'react';

// A light fill with the same hue's darkest text: every pair clears the 4.5:1
// WCAG contrast that the small number needs (5.6:1 for red, the lowest). The
// earlier white text on the 500 shades reached only 1.9:1 on yellow.
const SCORE_COLORS: Record<number, string> = {
  1: 'bg-red-400 text-red-950 border-red-400',
  2: 'bg-orange-400 text-orange-950 border-orange-400',
  3: 'bg-yellow-400 text-yellow-950 border-yellow-400',
  4: 'bg-green-400 text-green-950 border-green-400',
  5: 'bg-emerald-400 text-emerald-950 border-emerald-400',
};

/**
 * A 1–5 score picker (mood, energy) with its label. Clicking the chosen score
 * again clears it. `compact` is the smaller variant of the template editor,
 * which skips the 44px phone size: two of its rows sit side by side there.
 * The row wraps, so a long label (a summary's) puts the buttons under it.
 * `labelClassName` sets the label's width, so that rows stacked under each
 * other line up.
 *
 * The buttons are toggles in a labelled group, so a screen reader announces
 * the row's name and which score is on. The two ends also say low and high in
 * words.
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
  const d = useI18n();
  const labelId = useId();

  return (
    <div className={cn('flex flex-wrap items-center gap-y-1.5', compact ? 'gap-x-2' : 'gap-x-3')}>
      <Label id={labelId} className={cn('text-xs text-muted-foreground', labelClassName)}>
        {label}
      </Label>
      <div role='group' aria-labelledby={labelId} className={cn('flex', compact ? 'gap-1' : 'gap-1.5')}>
        {[1, 2, 3, 4, 5].map((s) => {
          const endName = s === 1 ? d.common.scoreLow(s) : s === 5 ? d.common.scoreHigh(s) : undefined;
          return (
            <button
              key={s}
              type='button'
              aria-pressed={value === s}
              aria-label={endName}
              title={endName}
              onClick={() => onChange(value === s ? undefined : s)}
              className={cn(
                'cursor-pointer rounded-full border text-xs font-medium transition-all',
                compact ? 'size-6' : 'touch-target size-7',
                value === s ? SCORE_COLORS[s] : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              {s}
            </button>
          );
        })}
      </div>
    </div>
  );
}
