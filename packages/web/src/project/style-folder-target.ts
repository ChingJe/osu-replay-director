/**
 * What the style menu's folder commands act on: the clips, cards or thumbnail whose Style section
 * it is. Making a style folder from a style, or opening one, draws them in the folder's style
 * as one step of the history; a folder is shown in a picture of them while it is chosen.
 */

import type { StyledType } from '@ord/core';

/** The things a Style section styles, as far as the folder commands need to know. */
export interface FolderTarget {
  /** The type of the styles they are drawn in. */
  readonly type: StyledType;
  /**
   * Shows them drawn in the style `styleId` as an edit in progress (a picture to choose a style
   * by); null takes that back. Nothing is a step of the history or saved until {@link use}.
   */
  preview(styleId: string | null): void;
  /**
   * Draws them in the draft `draft`, one step of the history. Where they are drawn in `start`
   * (the style the folder was made from) or in an earlier draft of the same style, what the
   * person set stays (`carryOptions`); where they are not they are drawn in `start` first when
   * there is one, so that they take its theme, and else in `draft` with its defaults. Nothing
   * happens for a target that is drawn in `draft` already. The reason when it was refused (a clip
   * on a locked track), else null.
   */
  use(change: { start: string | null; draft: string }): string | null;
  /** What the picture of them is copied from now; null when there is none. */
  picture(): HTMLCanvasElement | null;
}

/** A style id without its namespace: `combo.glow` of `draft-0123456789abcdef:combo.glow`. */
function styleName(styleId: string): string {
  return styleId.slice(styleId.indexOf(':') + 1);
}

/**
 * Whether `styleId` is a style a clip carries its options from to the draft `draft`: the style
 * the folder started from, or another version of the style of that name.
 */
export function carriesTo(
  styleId: string,
  draft: string,
  start: string | null,
  isDraft: (styleId: string) => boolean,
): boolean {
  return styleId === start || (isDraft(styleId) && styleName(styleId) === styleName(draft));
}

/**
 * What drawing a clip, card or thumbnail in the folder's draft takes (the one rule of
 * {@link FolderTarget.use}): the style to put it in first, with that style's theme (null: none),
 * and whether the draft is swapped in after that keeping what the person set. Nothing for one
 * that is drawn in the draft already.
 */
export function planFolderUse(
  styleId: string,
  { start, draft }: { start: string | null; draft: string },
  isDraft: (styleId: string) => boolean,
): { look: string | null; swap: boolean } {
  if (styleId === draft) return { look: null, swap: false };
  if (carriesTo(styleId, draft, start, isDraft)) return { look: null, swap: true };
  return { look: start ?? draft, swap: start !== null };
}
