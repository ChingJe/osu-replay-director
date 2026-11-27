/**
 * Taking a library file out of a project: every place the time line uses the file (`assetUses`),
 * and the time line and the look of new cards without them (`removeAssetUses`). An element clip
 * whose style names the file is deleted, together with the sound clips linked to it that play the
 * file and the links they are in; a sound clip that plays the file itself is deleted with its
 * links. A track the removal empties goes too. A card clip whose style has an option that names
 * the file stays: the option is left empty, as a card without a picture is. So does the look new
 * cards take (`scenes`), though it is not in the video and so not among the uses.
 */

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { choiceWithoutAsset, jobAssetHashes } from '../style-packs/style-assets.ts';
import type { SceneChoiceOptions } from '../style-packs/style-assets.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { trackLabel } from './ops/draft.ts';
import { removeClipsAndEmptyTracks } from './remove-clips.ts';

/** A clip of the time line that shows or plays the file. */
export interface AssetClipUse {
  readonly id: string;
  readonly kind: 'video' | 'audio';
  /** The track's label (`V3`, `A2`). */
  readonly track: string;
  /** The track's own name; empty when it has none. */
  readonly trackName: string;
  /** Video ms. */
  readonly start: number;
  readonly end: number;
  /** The name the time line shows for it. */
  readonly name: string;
}

/** A card clip with an option that names the file. */
export interface AssetCardUse {
  readonly id: string;
  readonly kind: SceneKind;
}

/** The look of new cards of a project: each kind's style and option values. */
export type AssetScenes = Readonly<Partial<Record<SceneKind, readonly SceneChoiceOptions[]>>>;

/** Where a time line uses a file. */
export interface AssetUses {
  /** The card clips whose options name the file, in the order of their tracks. */
  readonly cards: readonly AssetCardUse[];
  /** The clips that would go with them, in the order of their tracks. */
  readonly clips: readonly AssetClipUse[];
}

/** Where `timeline` uses the file `sha256`. */
export function assetUses(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): AssetUses {
  const clips: AssetClipUse[] = [];
  const cards: AssetCardUse[] = [];
  const add = (
    track: EditTimeline['video'][number] | EditTimeline['audio'][number],
    clip:
      | EditTimeline['video'][number]['clips'][number]
      | EditTimeline['audio'][number]['clips'][number],
    name: string,
  ): void => {
    clips.push({
      id: clip.id,
      kind: track.kind,
      track: trackLabel(timeline, track),
      trackName: track.name,
      start: clip.start,
      end: clipEnd(clip, timeline.clockRate),
      name: clip.name !== null && clip.name !== '' ? clip.name : name,
    });
  };
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'element' && clip.kind !== 'scene') continue;
      if (!jobAssetHashes({ clips: [clip] }, registry).has(sha256)) continue;
      if (clip.kind === 'scene') cards.push({ id: clip.id, kind: clip.scene });
      else add(track, clip, ELEMENT_TYPE_INFO[clip.type].name);
    }
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.asset.sha256 === sha256) {
        add(track, clip, clip.source.asset.name);
      }
    }
  }
  return { cards, clips };
}

/** What taking a file out of a project came to. */
export type AssetRemoval =
  | {
      readonly ok: true;
      /** False when nothing used the file: the time line and scenes are the ones given. */
      readonly changed: boolean;
      readonly timeline: EditTimeline;
      /** The scenes with the file left out of the options (the ones given when none names it). */
      readonly scenes: AssetScenes;
      readonly uses: AssetUses;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `timeline` and `scenes` without any use of the file `sha256` (see the module's notes), and what
 * was removed. Refused, changing nothing, when a clip to delete is on a locked track. The inputs
 * are not changed.
 */
export function removeAssetUses(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
  scenes: AssetScenes = {},
): AssetRemoval {
  const uses = assetUses(timeline, sha256, registry);
  let scenesNaming = false;
  const cleared = Object.fromEntries(
    Object.entries(scenes).map(([kind, looks]) => {
      const without = looks.map((choice) => choiceWithoutAsset(choice, sha256, registry));
      const named = without.some((choice, n) => choice !== looks[n]);
      if (named) scenesNaming = true;
      // The list given when none of its looks names the file.
      return [kind, named ? without : looks];
    }),
  );
  if (uses.clips.length === 0 && uses.cards.length === 0 && !scenesNaming) {
    return { ok: true, changed: false, timeline: timeline as EditTimeline, scenes, uses };
  }
  const tracks = [...timeline.video, ...timeline.audio];
  // A card whose option is emptied is changed in place, which a locked track does not allow either.
  for (const use of [...uses.clips, ...uses.cards]) {
    const track = tracks.find((t) => t.clips.some((clip) => clip.id === use.id))!;
    if (track.locked) return { ok: false, reason: `${trackLabel(timeline, track)} is locked` };
  }
  const doomed = new Set(uses.clips.map((use) => use.id));
  const cards = new Set(uses.cards.map((use) => use.id));
  // The time line itself when nothing in it changes.
  const next =
    doomed.size === 0 && cards.size === 0
      ? (timeline as EditTimeline)
      : (copyData(timeline) as EditTimeline);
  if (next !== timeline) {
    for (const track of next.video) {
      for (const clip of track.clips) {
        if (clip.kind === 'scene' && cards.has(clip.id)) {
          clip.options = choiceWithoutAsset(clip, sha256, registry).options;
        }
      }
    }
  }
  if (doomed.size > 0) removeClipsAndEmptyTracks(next, doomed);
  return { ok: true, changed: true, timeline: next, scenes: cleared, uses };
}
