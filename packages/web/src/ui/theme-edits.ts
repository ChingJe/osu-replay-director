/**
 * What a change in the Inspector's Theme section does, as the section is told of it: the owner of the
 * themes (the clips selected, or the thumbnail) turns each into a step of its history.
 */

import type { BuiltinThemeId, ThemeItem } from '@ord/core';

/** Every method is one step of the history, but the ones of a drag (`preview` and `cancel`). */
export interface ThemeEdits {
  /** `item` is set to `value` (a number is as the field shows it divided back to what is stored). */
  set(item: Readonly<ThemeItem>, value: string | number | boolean): void;
  /** A drag of a number shows `value` meanwhile; `finish` ends it as one step, `cancel` takes it back. */
  preview(item: Readonly<ThemeItem>, value: number): void;
  finish(item: Readonly<ThemeItem>): void;
  cancel(): void;
  /** The whole theme becomes the built-in theme `id`. */
  setBase(id: BuiltinThemeId): void;
  /**
   * `item` (the four judgement colours together for `judgements`, the whole theme for null) goes
   * back to the built-in theme it started from.
   */
  reset(item: Readonly<ThemeItem> | 'judgements' | null): void;
}
