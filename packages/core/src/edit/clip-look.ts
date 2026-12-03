/**
 * What a clip with a style is drawn by, as a value (an element clip's or a card's): the key clips
 * are compared and drawn by.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { PlayerOverrides } from '../styles/player-overrides.ts';
import type { BoardRows } from '../widgets/board-rows.ts';

/** What a styled clip is drawn by: its type (an element's, or a card's scene), style and options. */
export interface StyledLook {
  type: StyledType;
  styleId: string;
  options: OptionValues;
  /** The player values it shows in place of the data's; they are part of what is drawn. */
  player?: PlayerOverrides | undefined;
  /** The rows a leaderboard changed; part of what is drawn. */
  rows?: BoardRows | undefined;
}

/**
 * The key of a clip's style and options alone (keys in order, so the order they were written in
 * does not matter): what a layout preset keeps of a clip's look and what is compared with it.
 */
export function styleKey(clip: Readonly<Pick<StyledLook, 'type' | 'styleId' | 'options'>>): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return JSON.stringify([clip.type, clip.styleId, options]);
}

/**
 * The look of a clip as a string: its type, its style, its options, the player values it shows and
 * the rows it changed. Clips with the same key are drawn by one part. A card's type is its scene's
 * name (`playerCard`...), which no element type shares, so the key of a card never equals an
 * element's. A clip with neither has the key it had before they existed.
 */
export function lookKey(clip: Readonly<StyledLook>): string {
  const key = styleKey(clip);
  const own: string[] = [];
  if (clip.player !== undefined) own.push(pairsKey(clip.player));
  if (clip.rows !== undefined) own.push(rowsKey(clip.rows));
  return own.length === 0 ? key : `${key.slice(0, -1)},${own.join(',')}]`;
}

/** An object's fields as a string, in a fixed order. */
function pairsKey(fields: Readonly<object>): string {
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((field) => [field, (fields as Record<string, unknown>)[field]]),
  );
}

/** The rows a leaderboard changed as a string: the edits in the order of their ids. */
function rowsKey(rows: Readonly<BoardRows>): string {
  return JSON.stringify({
    edits: Object.keys(rows.edits)
      .sort()
      .map((id) => [id, pairsKey(rows.edits[id]!)]),
    added: rows.added.map(pairsKey),
  });
}
