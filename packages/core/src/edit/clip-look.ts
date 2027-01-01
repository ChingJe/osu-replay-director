/**
 * What a clip with a style is drawn by, as a value (an element clip's or a card's): the key clips
 * are compared and drawn by.
 */

import type { OtherPlay } from './edit-timeline.ts';
import type { StyledType } from '../styles/element-types.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { BeatmapOverrides } from '../styles/beatmap-overrides.ts';
import type { FramedPicture, PlayerOverrides } from '../styles/player-overrides.ts';
import { hiddenModsOf } from '../scenes/hidden-mods.ts';
import type { BoardRows } from '../widgets/board-rows.ts';
import type { TopPlays } from '../scenes/top-plays.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { playOf } from './plays.ts';

/**
 * What a styled clip is drawn by: its type (an element's, or a card's scene), style, options and
 * component theme.
 */
export interface StyledLook {
  type: StyledType;
  styleId: string;
  options: OptionValues;
  /** The component theme it is drawn with; a clip with another theme is another look. */
  theme: Readonly<ComponentTheme>;
  /** The player values it shows in place of the data's; they are part of what is drawn. */
  player?: PlayerOverrides | undefined;
  /** Those of the second play on a card of two; part of what is drawn. */
  secondPlayer?: PlayerOverrides | undefined;
  /** The website's beatmap values it shows in place of the data's; part of what is drawn. */
  beatmap?: BeatmapOverrides | undefined;
  /** The rows a leaderboard changed; part of what is drawn. */
  rows?: BoardRows | undefined;
  /** The best scores a results card changed; part of what is drawn. */
  topPlays?: TopPlays | undefined;
  /** The skin whose mod icons it draws, or the skin it is drawn with; part of what is drawn. */
  skinId?: string | undefined;
  /** The mods a card leaves out of what it reads of the play; part of what is drawn. */
  hiddenMods?: readonly string[] | undefined;
  /** Whether the beatmap's skin elements are left out; set on a clip drawn in a style of the skin's images. */
  ignoreBeatmapSkin?: boolean | undefined;
  /** The play it shows: what draws an element is made for the hit windows of one play. */
  play?: OtherPlay | undefined;
}

/**
 * The themes' keys by theme object. The key is long, so it is made once for each theme object.
 * That is only right while a theme object is never changed in place: every edit gives the clip a
 * new theme (a copy with the change), as `setThemeItem` does. Code that changed a theme's field would
 * leave the key of the look stale and the clips drawn as they were.
 */
const THEME_KEYS = new WeakMap<object, string>();

/** `value` as JSON with the fields of every object in order of their names. */
function sortedJson(value: unknown): string {
  return JSON.stringify(value, (_key, field: unknown) =>
    typeof field === 'object' && field !== null && !Array.isArray(field)
      ? Object.fromEntries(Object.entries(field).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : field,
  );
}

/** A theme as a string (the order its fields were written in does not matter). */
function themeKey(theme: Readonly<ComponentTheme>): string {
  let key = THEME_KEYS.get(theme);
  if (key === undefined) {
    key = sortedJson(theme);
    THEME_KEYS.set(theme, key);
  }
  return key;
}

/**
 * The key of a clip's style, options and theme alone (option keys in order, so the order they
 * were written in does not matter): what a layout preset keeps of a clip's look and what is
 * compared with it.
 */
export function styleKey(
  clip: Readonly<Pick<StyledLook, 'type' | 'styleId' | 'options' | 'theme'>>,
): string {
  const options = Object.keys(clip.options)
    .sort()
    .map((key) => [key, clip.options[key]]);
  return `${JSON.stringify([clip.type, clip.styleId, options]).slice(0, -1)},${themeKey(clip.theme)}]`;
}

/**
 * The look of a clip as a string: its type, its style, its options, its theme, the player and beatmap values it
 * shows, the rows and the best scores it changed, the mods it hides and its skin (the skin of its mod icons, or the skin and switch it is drawn with). Clips with the same key are drawn by one part. A card's type is
 * its scene's name (`playerCard`...), which no element type shares, so the key of a card never
 * equals an element's. A clip with neither player values nor rows has no part for them in its key.
 * How the clip's own pictures are framed is not in it: each draw gives that (`ownValuesOf`), so that
 * dragging a picture in its frame makes nothing again.
 */
export function lookKey(clip: Readonly<StyledLook>): string {
  const key = styleKey(clip);
  const own: string[] = [];
  if (clip.player !== undefined) own.push(pairsKey(clip.player));
  if (clip.secondPlayer !== undefined) {
    own.push(`{"secondPlayer":${pairsKey(clip.secondPlayer)}}`);
  }
  // Named, as both kinds of values have a `playCount`.
  if (clip.beatmap !== undefined) own.push(`{"beatmap":${pairsKey(clip.beatmap)}}`);
  if (clip.rows !== undefined) own.push(rowsKey(clip.rows));
  if (clip.topPlays !== undefined) own.push(rowsKey(clip.topPlays));
  // A clip drawn with a skin's images (it has the switch) is another look for each skin and
  // switch; any other clip's skin is the one of its mod icons.
  if (clip.ignoreBeatmapSkin !== undefined) {
    own.push(
      JSON.stringify({ skin: clip.skinId ?? null, ignoreBeatmapSkin: clip.ignoreBeatmapSkin }),
    );
  } else if (clip.skinId !== undefined) own.push(JSON.stringify({ modIcons: clip.skinId }));
  const hidden = hiddenModsOf(clip.hiddenMods);
  if (hidden.length > 0) own.push(JSON.stringify({ hiddenMods: hidden }));
  if (playOf(clip) !== 1) own.push(JSON.stringify({ play: playOf(clip) }));
  return own.length === 0 ? key : `${key.slice(0, -1)},${own.join(',')}]`;
}

/** The values a clip shows of its own, as each draw of it gives them to what its look is drawn by. */
export interface OwnValues {
  readonly player?: Readonly<PlayerOverrides> | undefined;
  readonly secondPlayer?: Readonly<PlayerOverrides> | undefined;
  readonly rows?: Readonly<BoardRows> | undefined;
  readonly topPlays?: Readonly<TopPlays> | undefined;
}

/** The values `clip` has of its own; undefined for a clip with none. */
export function ownValuesOf(clip: OwnValues): OwnValues | undefined {
  const { player, secondPlayer, rows, topPlays } = clip;
  if ([player, secondPlayer, rows, topPlays].every((own) => own === undefined)) return undefined;
  return { player, secondPlayer, rows, topPlays };
}

/** A value without the framing of its picture, if it is a framed picture. */
function unframed(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, 'frame')) return value;
  const { frame: _, ...picture } = value as FramedPicture;
  return picture;
}

/** An object's fields as a string, in a fixed order, its framed pictures without their framing. */
function pairsKey(fields: Readonly<object>): string {
  return JSON.stringify(
    Object.keys(fields)
      .sort()
      .map((field) => [field, unframed((fields as Record<string, unknown>)[field])]),
  );
}

/** The rows a leaderboard (or the best scores a results card) changed as a string: the edits in the order of their ids. */
function rowsKey(rows: Readonly<BoardRows | TopPlays>): string {
  return JSON.stringify({
    edits: Object.keys(rows.edits)
      .sort()
      .map((id) => [id, pairsKey(rows.edits[id]!)]),
    added: rows.added.map(pairsKey),
  });
}
