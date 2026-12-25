/**
 * The tracks of the built-in layout presets and of the default look (`builtinTracks`): one track
 * for each element, named after its type, with one clip over the whole play that reads the replay;
 * the skip button and the countdown are made so too and cut to the times the play shows them when
 * they are laid out. The tracks come in the folders and the order a new time line puts them in:
 * the skin's HUD and the widgets over the playfield (a folder when a category has two tracks or
 * more), the user's own over the cards.
 */

import { copyData } from '../field-checks.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { REPLAY_ELEMENT_TYPES } from '../edit/clips.ts';
import { CLIP_DEFAULTS, foldered, restingTransform } from '../edit/element-tracks.ts';
import { elementCategory } from '../edit/element-look.ts';
import { uniqueId } from '../edit/ids.ts';
import type { ElementCategory } from '../edit/element-look.ts';
import type { ClipTransform, ElementClipType } from '../edit/edit-timeline.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from '../edit/preset-tracks.ts';
import { STRUCTURE_IDS } from '../edit/structure-tracks.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';

/** One element of a built-in layout preset: the track it gets and the clip on it. */
export interface BuiltinTrackEntry {
  /** The track's id (kebab-case): layout presets and projects are matched by it. */
  id: string;
  type: ElementClipType;
  /** The style's name within its type: `classic` is `builtin:<type>.classic`. */
  style: string;
  /** Option values over the style's defaults. */
  options?: OptionValues;
  /** The clip's box in the reference frame; null for the style's own place. */
  rect: LayoutRect | null;
}

/** An element of a look whose style and options are settled: the track it gets and its clip. */
export interface ResolvedTrackEntry {
  /** The track's id (kebab-case). */
  id: string;
  type: ElementClipType;
  /** The full id of the style (`builtin:combo.arc`, `mine:combo.coral`). */
  styleId: string;
  /** Every option of the style, complete. */
  options: OptionValues;
  /** The clip's box in the reference frame; null for the style's own place. */
  rect: LayoutRect | null;
  scale?: number;
  /** The theme the clip is drawn with. */
  theme: Readonly<ComponentTheme>;
}

export function elementClipId(trackId: string): string {
  return `${trackId}-1`;
}

/** The clip an entry makes: over the whole play, reading the replay in step with the playfield. */
function resolvedClip(entry: Readonly<ResolvedTrackEntry>): LayoutPresetElementClip {
  const transform = restingTransform(entry.rect);
  if (entry.scale !== undefined) transform.scale.value = entry.scale;
  return {
    id: elementClipId(entry.id),
    kind: 'element',
    ...CLIP_DEFAULTS,
    type: entry.type,
    styleId: entry.styleId,
    options: copyData(entry.options),
    theme: copyData(entry.theme),
    anchor: 'auto',
    replay: REPLAY_ELEMENT_TYPES.includes(entry.type) ? { offset: 0 } : null,
    media: { inPoint: 0, speed: 1 },
    transform,
    timing: {
      start: { to: 'gameplayStart', offset: 0 },
      end: { to: 'playEnd', offset: 0 },
    },
  };
}

/** The clip a built-in entry makes. */
function entryClip(
  entry: Readonly<BuiltinTrackEntry>,
  theme: Readonly<ComponentTheme>,
): LayoutPresetElementClip {
  const styleId = `builtin:${entry.type}.${entry.style}`;
  const style = BUILTIN_STYLES.get(styleId);
  if (style === undefined) throw new Error(`No built-in style ${styleId}`);
  return resolvedClip({
    id: entry.id,
    type: entry.type,
    styleId,
    options: resolveOptions(style.options, entry.options ?? {}).values,
    rect: entry.rect,
    theme,
  });
}

/**
 * The tracks part for `entries`, bottom to top as a new time line has them: the background, the
 * playfield, the entries over the playfield in their order (folders by category), the cards, then
 * the entries of the user's own kinds. Every clip is drawn with a copy of `theme`.
 */
export function builtinTracks(
  entries: readonly BuiltinTrackEntry[],
  theme: Readonly<ComponentTheme>,
  playfield: LayoutRect | null = null,
): LayoutPresetTracks {
  return tracksOfClips(
    entries.map((entry) => ({ type: entry.type, id: entry.id, clip: entryClip(entry, theme) })),
    restingTransform(playfield),
  );
}

/**
 * The tracks part for the element entries of a look (`resolved`), each with its own style and
 * theme, laid out as {@link builtinTracks} lays out the built-in ones.
 */
export function lookTracks(
  resolved: readonly ResolvedTrackEntry[],
  playfield: Readonly<ClipTransform>,
): LayoutPresetTracks {
  const free = clashingTrackIds(resolved);
  return tracksOfClips(
    resolved.map((entry) => {
      const id = free.get(entry.id) ?? entry.id;
      return { type: entry.type, id, clip: resolvedClip({ ...entry, id }) };
    }),
    playfield,
  );
}

/**
 * The track ids of `entries` that a structure track or a folder of tracks of the same look takes,
 * each with the free id its track gets instead (`cards` becomes `cards-2`, as a project names it).
 */
export function clashingTrackIds(
  entries: readonly Pick<ResolvedTrackEntry, 'id' | 'type' | 'styleId'>[],
): Map<string, string> {
  const { groups } = foldered(
    entries.map((entry) => ({ track: { group: null }, category: elementCategory(entry) })),
  );
  const made = new Set<string>([...Object.values(STRUCTURE_IDS), ...groups.map(({ id }) => id)]);
  const taken = new Set([...made, ...entries.flatMap(({ id }) => [id, elementClipId(id)])]);
  const free = new Map<string, string>();
  for (const { id } of entries) {
    if (!made.has(id) || free.has(id)) continue;
    let next = uniqueId(taken, id);
    while (taken.has(elementClipId(next))) next = uniqueId(taken, id);
    taken.add(elementClipId(next));
    free.set(id, next);
  }
  return free;
}

function tracksOfClips(
  entries: readonly { type: ElementClipType; id: string; clip: LayoutPresetElementClip }[],
  playfield: Readonly<ClipTransform>,
): LayoutPresetTracks {
  const tracks: { track: LayoutPresetVideoTrack; category: ElementCategory }[] = entries.map(
    ({ id, type, clip }) => {
      return {
        category: elementCategory(clip),
        track: {
          id,
          name: ELEMENT_TYPE_INFO[type].name.slice(0, 40),
          group: null,
          locked: false,
          kind: 'video',
          disabled: false,
          clips: [clip],
          transitions: [],
        },
      };
    },
  );
  const hud = foldered(tracks.filter(({ category }) => category !== 'overlays'));
  const overlays = foldered(tracks.filter(({ category }) => category === 'overlays'));
  return {
    video: [
      { role: 'background', id: STRUCTURE_IDS.background },
      { role: 'playfield', id: STRUCTURE_IDS.playfield, transform: copyData(playfield) },
      ...hud.tracks,
      { role: 'cards', id: STRUCTURE_IDS.cards },
      ...overlays.tracks,
    ],
    audio: [
      { role: 'gameplayAudio', id: STRUCTURE_IDS.gameplayAudio },
      { role: 'cardMusic', id: STRUCTURE_IDS.cardMusic },
    ],
    groups: [...hud.groups, ...overlays.groups],
    links: [],
  };
}
