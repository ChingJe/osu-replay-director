/**
 * Taking a library file out of a project: every place a layout and a time line use the file
 * (`assetUses`), and the layout and time line without them (`removeAssetUses`). An element that
 * names the file is deleted from the layout together with all its clips, the sound clips that
 * take their sound from it and the links they are in; a sound clip that plays the file itself
 * is deleted with its links. A track the removal empties goes too, as it does when a layout
 * removes an element. A card whose style has an option that names the file stays: the option is
 * left empty, as a card without a picture is.
 */

import { copyData } from '../field-checks.ts';
import { choiceWithoutAsset, jobAssetHashes } from '../layout/layout-assets.ts';
import type { SceneChoiceOptions } from '../layout/layout-assets.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { PlacedElement, VideoLayout } from '../layout/layout.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { trackLabel } from './ops/draft.ts';
import { removeClipsAndEmptyTracks } from './reconcile.ts';

/** An element of the layout that names the file. */
export interface AssetElementUse {
  readonly id: string;
  /** The name the layers list shows. */
  readonly name: string;
}

/** A clip of the time line that shows or plays the file, itself or through an element. */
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

/** Where a layout, a time line and the scenes' cards use a file. */
export interface AssetUses {
  readonly elements: readonly AssetElementUse[];
  /** The cards whose options name the file, in the order of the scenes given. */
  readonly scenes: readonly AssetSceneUse[];
  /** The clips that would go with them, in the order of their tracks. */
  readonly clips: readonly AssetClipUse[];
}

/** The elements of `layout` whose asset options name `sha256` (by styles `registry` has). */
function elementsNaming(
  layout: Readonly<VideoLayout>,
  sha256: string,
  registry: StyleRegistry,
): PlacedElement[] {
  return layout.elements.filter((element) =>
    jobAssetHashes({ layout: { elements: [element] } }, registry).has(sha256),
  );
}

const nameOfElement = (element: Readonly<PlacedElement>): string =>
  element.name ?? ELEMENT_TYPE_INFO[element.type].name;

/** The scenes of `scenes` whose cards name the file `sha256` (by styles `registry` has). */
function scenesNaming(scenes: AssetScenes, sha256: string, registry: StyleRegistry): SceneKind[] {
  return (Object.entries(scenes) as [SceneKind, SceneChoiceOptions][])
    .filter(([kind, choice]) =>
      jobAssetHashes({ scenes: { [kind]: choice } }, registry).has(sha256),
    )
    .map(([kind]) => kind);
}

/** Where `layout`, `timeline` and the cards of `scenes` use the file `sha256`. */
export function assetUses(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
  scenes: AssetScenes = {},
): AssetUses {
  const named = elementsNaming(layout, sha256, registry);
  const byId = new Map(named.map((element) => [element.id, element]));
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
      const element = clip.kind === 'element' ? byId.get(clip.elementId) : undefined;
      if (element !== undefined) add(track, clip, nameOfElement(element));
    }
  }
  for (const track of timeline.audio) {
    for (const clip of track.clips) {
      if (clip.kind !== 'media') continue;
      if (clip.source.kind === 'asset') {
        if (clip.source.asset.sha256 === sha256) add(track, clip, clip.source.asset.name);
      } else {
        const element = byId.get(clip.source.elementId);
        if (element !== undefined) add(track, clip, nameOfElement(element));
      }
    }
  }
  return {
    elements: named.map((element) => ({ id: element.id, name: nameOfElement(element) })),
    scenes: scenesNaming(scenes, sha256, registry).map((kind) => ({ kind })),
    clips,
  };
}

/** What taking a file out of a project came to. */
export type AssetRemoval =
  | {
      readonly ok: true;
      /** False when nothing used the file: the layout and time line are the ones given. */
      readonly changed: boolean;
      readonly layout: VideoLayout;
      readonly timeline: EditTimeline;
      /** The scenes with the file left out of their cards' options (the ones given when none names it). */
      readonly scenes: AssetScenes;
      readonly uses: AssetUses;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `layout`, `timeline` and `scenes` without any use of the file `sha256` (see the module's
 * notes), and what was removed. Refused, changing nothing, when a clip to delete is on a locked track. The inputs
 * are not changed.
 */
export function removeAssetUses(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
  scenes: AssetScenes = {},
): AssetRemoval {
  const uses = assetUses(layout, timeline, sha256, registry, scenes);
  if (uses.elements.length === 0 && uses.clips.length === 0 && uses.scenes.length === 0) {
    return {
      ok: true,
      changed: false,
      layout: layout as VideoLayout,
      timeline: timeline as EditTimeline,
      scenes,
      uses,
    };
  }
  const tracks = [...timeline.video, ...timeline.audio];
  for (const use of uses.clips) {
    const track = tracks.find((t) => t.clips.some((clip) => clip.id === use.id))!;
    if (track.locked) return { ok: false, reason: `${use.track} is locked` };
  }
  const doomed = new Set(uses.clips.map((use) => use.id));
  const gone = new Set(uses.elements.map((element) => element.id));
  // The time line itself when no clip goes (only a card's option or a layout's element).
  const next =
    doomed.size === 0 ? (timeline as EditTimeline) : (copyData(timeline) as EditTimeline);
  if (doomed.size > 0) removeClipsAndEmptyTracks(next, doomed);
  return {
    ok: true,
    changed: true,
    // The layout object itself when no element goes (only sound clips of the file): the look is not edited.
    layout:
      gone.size === 0
        ? (layout as VideoLayout)
        : { ...layout, elements: layout.elements.filter((element) => !gone.has(element.id)) },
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
