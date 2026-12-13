// Whether the text of a dictation field runs under the controls in its bottom
// right corner. A textarea's text cannot flow around a corner, so the field
// measures where its last visual line ends and, only when that line would sit
// under the controls, adds bottom padding that lifts it above them. Pure
// geometry (no DOM), so it can be tested without a browser.
//
// All lengths are CSS pixels in the textarea's padding box, measured as it
// would be without that extra padding (deciding on the padded layout would
// undo its own decision on the next measurement).

export interface CornerBox {
  /** Bottom of the text (padding-top plus the wrapped content height), as in a box that never scrolls. */
  textBottom: number;
  /** The textarea's own bottom padding, without the extra. */
  paddingBottom: number;
  /** min-height, as a padding-box height (0 when none). */
  minHeight: number;
  /** max-height, as a padding-box height (Infinity when none). */
  maxHeight: number;
  /** A height fixed from outside (the user dragged the resize handle), as a padding-box height; null while the box sizes to its content. */
  fixedHeight: number | null;
}

/**
 * Where the bottom of the last visual line shows, with the box scrolled to its
 * end: when the text overflows the box (see boxHeight), the last line stops at
 * the bottom padding.
 */
export function lastLineBottom(box: CornerBox): number {
  return Math.min(box.textBottom, boxHeight(box) - box.paddingBottom);
}

/** The padding-box height: fixed, or sized to the content within min/max height (field-sizing: content). */
export function boxHeight({ textBottom, paddingBottom, minHeight, maxHeight, fixedHeight }: CornerBox): number {
  return fixedHeight ?? Math.min(maxHeight, Math.max(minHeight, textBottom + paddingBottom));
}

export interface CornerCollision {
  /** x where the last visual line ends. */
  lineEnd: number;
  /** y of the last visual line's bottom (see lastLineBottom). */
  lineBottom: number;
  /** The controls' left edge. */
  controlsLeft: number;
  /** The controls' top edge. */
  controlsTop: number;
  /** Space kept between the end of the text and the controls. */
  gap: number;
}

/**
 * True when the last line both ends within the controls' horizontal zone
 * (their left edge minus the gap) and reaches below their top edge. A line
 * that ends left of them, or text with empty space under it, needs nothing.
 */
export function runsUnderControls({ lineEnd, lineBottom, controlsLeft, controlsTop, gap }: CornerCollision): boolean {
  return lineEnd > controlsLeft - gap && lineBottom > controlsTop;
}
