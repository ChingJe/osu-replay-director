/**
 * Taking a library file out of a project: every place the time line and the scenes use the file
 * (`assetUses`), and the time line and scenes without them (`removeAssetUses`). An element clip
 * whose style names the file is deleted, together with the sound clips linked to it that play the
 * file and the links they are in; a sound clip that plays the file itself is deleted with its
 * links. A track the removal empties goes too. A card whose style has an option that names the
 * file stays: the option is left empty, as a card without a picture is.
 */

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import { choiceWithoutAsset, jobAssetHashes } from '../style-pack/style-assets.ts';
import type { SceneChoiceOptions } from '../style-pack/style-assets.ts';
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

/** A scene whose card has an option that names the file. */
export interface AssetSceneUse {
  readonly kind: SceneKind;
}

/** The scenes of a project: each one's style and option values. */
export type AssetScenes = Readonly<Partial<Record<SceneKind, SceneChoiceOptions>>>;

/** Where a time line and the scenes' cards use a file. */
export interface AssetUses {
  /** The cards whose options name the file, in the order of the scenes given. */
  readonly scenes: readonly AssetSceneUse[];
  /** The clips that would go with them, in the order of their tracks. */
  readonly clips: readonly AssetClipUse[];
}

/** The scenes of `scenes` whose cards name the file `sha256` (by styles `registry` has). */
function scenesNaming(scenes: AssetScenes, sha256: string, registry: StyleRegistry): SceneKind[] {
  return (Object.entries(scenes) as [SceneKind, SceneChoiceOptions][])
    .filter(([kind, choice]) =>
      jobAssetHashes({ scenes: { [kind]: choice } }, registry).has(sha256),
    )
    .map(([kind]) => kind);
}

/** Where `timeline` and the cards of `scenes` use the file `sha256`. */
export function assetUses(
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
  scenes: AssetScenes = {},
): AssetUses {
  const clips: AssetClipUse[] = [];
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
      if (clip.kind !== 'element') continue;
      if (jobAssetHashes({ clips: [clip] }, registry).has(sha256)) {
        add(track, clip, ELEMENT_TYPE_INFO[clip.type].name);
      }
    }
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'media' && clip.source.asset.sha256 === sha256) {
        add(track, clip, clip.source.asset.name);
      }
    }
  }
  return {
    scenes: scenesNaming(scenes, sha256, registry).map((kind) => ({ kind })),
    clips,
  };
}

/** What taking a file out of a project came to. */
export type AssetRemoval =
  | {
      readonly ok: true;
      /** False when nothing used the file: the time line and scenes are the ones given. */
      readonly changed: boolean;
      readonly timeline: EditTimeline;
      /** The scenes with the file left out of their cards' options (the ones given when none names it). */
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
  const uses = assetUses(timeline, sha256, registry, scenes);
  if (uses.clips.length === 0 && uses.scenes.length === 0) {
    return { ok: true, changed: false, timeline: timeline as EditTimeline, scenes, uses };
  }
  const tracks = [...timeline.video, ...timeline.audio];
  for (const use of uses.clips) {
    const track = tracks.find((t) => t.clips.some((clip) => clip.id === use.id))!;
    if (track.locked) return { ok: false, reason: `${use.track} is locked` };
  }
  const doomed = new Set(uses.clips.map((use) => use.id));
  // The time line itself when no clip goes (only a card's option).
  const next =
    doomed.size === 0 ? (timeline as EditTimeline) : (copyData(timeline) as EditTimeline);
  if (doomed.size > 0) removeClipsAndEmptyTracks(next, doomed);
  return {
    ok: true,
    changed: true,
    timeline: next,
    scenes: Object.fromEntries(
      Object.entries(scenes).map(([kind, choice]) => [
        kind,
        choiceWithoutAsset(choice, sha256, registry),
      ]),
    ),
    uses,
  };
}
