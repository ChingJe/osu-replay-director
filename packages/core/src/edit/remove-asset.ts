/**
 * Taking a library file out of a project: every place a layout and a time line use the file
 * (`assetUses`), and the layout and time line without them (`removeAssetUses`). An element that
 * names the file is deleted from the layout together with all its clips, the sound clips that
 * take their sound from it and the links they are in; a sound clip that plays the file itself
 * is deleted with its links. A track the removal empties goes too, as it does when a layout
 * removes an element.
 */

import { copyData } from '../field-checks.ts';
import { jobAssetHashes } from '../layout/layout-assets.ts';
import type { PlacedElement, VideoLayout } from '../layout/layout.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipEnd } from './clips.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { isLocked, trackLabel } from './ops/draft.ts';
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

/** Where a layout and a time line use a file. */
export interface AssetUses {
  readonly elements: readonly AssetElementUse[];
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
    jobAssetHashes({ elements: [element] }, registry).has(sha256),
  );
}

const nameOfElement = (element: Readonly<PlacedElement>): string =>
  element.name ?? ELEMENT_TYPE_INFO[element.type].name;

/** Where `layout` and `timeline` use the file `sha256`. */
export function assetUses(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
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
      readonly uses: AssetUses;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `layout` and `timeline` without any use of the file `sha256` (see the module's notes), and what
 * was removed. Refused, changing nothing, when a clip to delete is on a locked track. The inputs
 * are not changed.
 */
export function removeAssetUses(
  layout: Readonly<VideoLayout>,
  timeline: Readonly<EditTimeline>,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): AssetRemoval {
  const uses = assetUses(layout, timeline, sha256, registry);
  if (uses.elements.length === 0 && uses.clips.length === 0) {
    return {
      ok: true,
      changed: false,
      layout: layout as VideoLayout,
      timeline: timeline as EditTimeline,
      uses,
    };
  }
  const tracks = [...timeline.video, ...timeline.audio];
  for (const use of uses.clips) {
    const track = tracks.find((t) => t.clips.some((clip) => clip.id === use.id))!;
    if (isLocked(timeline, track)) return { ok: false, reason: `${use.track} is locked` };
  }
  const doomed = new Set(uses.clips.map((use) => use.id));
  // The video tracks the removal empties: clips on other tracks that follow them follow none after.
  const emptied = new Set(
    timeline.video
      .filter((track) => track.clips.length > 0 && track.clips.every((clip) => doomed.has(clip.id)))
      .map((track) => track.id),
  );
  for (const track of timeline.video) {
    if (emptied.has(track.id) || !isLocked(timeline, track)) continue;
    const follower = track.clips.some(
      (clip) => clip.kind === 'element' && clip.follows !== null && emptied.has(clip.follows),
    );
    if (follower) {
      return {
        ok: false,
        reason: `${trackLabel(timeline, track)} is locked, and a clip on it follows a track this would remove`,
      };
    }
  }
  const gone = new Set(uses.elements.map((element) => element.id));
  const next = copyData(timeline) as EditTimeline;
  removeClipsAndEmptyTracks(next, doomed);
  return {
    ok: true,
    changed: true,
    // The layout object itself when no element goes (only sound clips of the file): the look is not edited.
    layout:
      gone.size === 0
        ? (layout as VideoLayout)
        : { ...layout, elements: layout.elements.filter((element) => !gone.has(element.id)) },
    timeline: next,
    uses,
  };
}
