/**
 * The pieces of a time line that belong to the elements of the layout: the folders their tracks go
 * in, the track and clips an element gets, and the sound of a video element. A new time line
 * (`buildEditTimeline`) and a layout change (`reconcileElementClips`) lay them out the same way.
 */

import type { PlacedElement } from '../layout/layout.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { resolveStyle } from '../styles/registry.ts';
import { playfieldVideoSpans } from './appearance.ts';
import { clipEnd, REPLAY_ELEMENT_TYPES, TIME_EPSILON } from './clips.ts';
import type {
  AudioClip,
  AudioTrack,
  ClipTransform,
  ElementClip,
  Group,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { fixed } from './keyframes.ts';
import { MIN_CLIP_MS, NAME_LIMITS } from './limits.ts';
import type { BeatmapSpan } from './play-facts.ts';

/**
 * The folders a new time line puts element tracks in, by category: the skin's HUD (elements drawn
 * in a style of the skin), the application's widgets, and what the user adds (text, pictures,
 * videos, logos).
 */
export const ELEMENT_CATEGORIES = ['skinHud', 'widgets', 'overlays'] as const;
export type ElementCategory = (typeof ELEMENT_CATEGORIES)[number];

export const CATEGORY_GROUPS: Readonly<
  Record<ElementCategory, { id: string; name: string; collapsed: boolean }>
> = {
  skinHud: { id: 'skin-hud', name: 'Skin HUD', collapsed: true },
  widgets: { id: 'widgets', name: 'Widgets', collapsed: true },
  overlays: { id: 'overlays', name: 'Overlays', collapsed: false },
};

/** An element's category: `overlays` for the kinds the user adds, `skinHud` when its style draws the skin's, else `widgets`. */
export function elementCategory(element: Readonly<PlacedElement>): ElementCategory {
  if (ELEMENT_TYPE_INFO[element.type].group === 'custom') return 'overlays';
  const { style } = resolveStyle(BUILTIN_STYLES, element.type, element.styleId);
  return style?.needs.includes('skin') === true ? 'skinHud' : 'widgets';
}

/** A transform at rest in `rect`, turned and faded as given. */
export function restingTransform(
  rect: PlacedElement['rect'],
  rotation: number,
  opacity: number,
): ClipTransform {
  return {
    rect: rect === null ? null : { ...rect },
    position: fixed([0, 0]),
    scale: fixed(1),
    rotation: fixed(rotation),
    opacity: fixed(opacity),
    crop: fixed([0, 0, 0, 0]),
  };
}

/** What a clip has before the user sets anything: enabled, unnamed and without fades. */
export const CLIP_DEFAULTS = Object.freeze({
  disabled: false,
  name: null,
  fadeInMs: 0,
  fadeOutMs: 0,
});

export const AUDIO_DEFAULTS = Object.freeze({ ...CLIP_DEFAULTS, gainDb: 0 });

export function trackName(name: string): string {
  return name.slice(0, NAME_LIMITS.track);
}

export function videoTrack(id: string, name: string, clips: VideoClip[]): VideoTrack {
  const shared = { id, name: trackName(name), group: null, locked: false };
  return {
    ...shared,
    kind: 'video',
    hidden: false,
    disabled: false,
    priority: null,
    clips,
    transitions: [],
  };
}

export function audioTrack(id: string, name: string, clips: AudioClip[], volumeDb = 0): AudioTrack {
  const shared = { id, name: trackName(name), group: null, locked: false };
  return { ...shared, kind: 'audio', muted: false, volumeDb, clips };
}

/** The scene of the video a structure clip shows, for the elements' `scenes`; null for a failure effect or a background. */
export function sceneOf(clip: Readonly<VideoClip>): PlacedElement['scenes'][number] | null {
  if (clip.kind === 'playfield') return 'gameplay';
  if (clip.kind === 'scene') return clip.scene;
  return null;
}

/**
 * The video clips an element shows in: one over each run of touching structure clips (the cards
 * and the playfield) of its scenes. An element that reads the replay is cut where its data
 * changes, between a run that shows the play (the clip reads the replay from where the playfield
 * is, at the play's rate) and a run on a card (it shows the result). An element that is seen only
 * at times (`appears`, the beatmap times of its type in `Appearances`) has its clips only over
 * those times of the play, none where the play never shows it, and in no other scene; a stretch
 * shorter than the shortest clip is left out.
 */
export function elementClips(
  element: Readonly<PlacedElement>,
  key: string,
  structure: readonly VideoClip[],
  rate: number,
  appears: readonly BeatmapSpan[] | undefined,
): ElementClip[] {
  const reads = REPLAY_ELEMENT_TYPES.includes(element.type);
  /** A run of video time; `replay` is the replay it shows from `start` (null on a card). */
  interface Run {
    start: number;
    end: number;
    replay: { inPoint: number } | null;
  }
  const runs: Run[] = [];
  const add = (start: number, end: number, replayAt: number | null): void => {
    if (appears !== undefined && end - start < MIN_CLIP_MS) return;
    const replay = reads && replayAt !== null ? { inPoint: replayAt } : null;
    const last = runs[runs.length - 1];
    // Runs touch when the data does not change: the same replay, going on, or both results.
    const goesOn =
      last !== undefined &&
      Math.abs(last.end - start) <= TIME_EPSILON &&
      (last.replay === null
        ? replay === null
        : replay !== null &&
          Math.abs(last.replay.inPoint + (start - last.start) * rate - replay.inPoint) <=
            TIME_EPSILON);
    if (goesOn) last.end = end;
    else runs.push({ start, end, replay });
  };
  for (const clip of structure) {
    const scene = sceneOf(clip);
    if (scene === null || !element.scenes.includes(scene)) continue;
    if (clip.kind === 'playfield') {
      if (appears === undefined) add(clip.start, clipEnd(clip, rate), clip.inPoint);
      else {
        for (const span of playfieldVideoSpans(clip, rate, appears)) {
          add(span.start, span.end, clip.inPoint + (span.start - clip.start) * rate);
        }
      }
    } else if (appears === undefined) {
      add(clip.start, clipEnd(clip, rate), null);
    }
  }
  return runs.map((run, index) => ({
    id: `${key}-${index + 1}`,
    kind: 'element',
    start: run.start,
    ...CLIP_DEFAULTS,
    elementId: element.id,
    duration: run.end - run.start,
    replay: run.replay,
    media: { inPoint: 0 },
    transform: restingTransform(element.rect, element.rotation, element.opacity),
  }));
}

/** Whether a video element mixes its sound in (its `audio` option). */
export function hasSound(element: Readonly<PlacedElement>): boolean {
  return element.type === 'video' && element.options.audio === 'mix';
}

/**
 * The element tracks over the playfield track in their order, those of a category with two tracks or
 * more brought together at the place of the category's first track and put in its folder.
 */
export function foldered(above: readonly { track: VideoTrack; category: ElementCategory }[]): {
  tracks: VideoTrack[];
  groups: Group[];
} {
  const counts = new Map<ElementCategory, number>();
  for (const { category } of above) counts.set(category, (counts.get(category) ?? 0) + 1);
  const tracks: VideoTrack[] = [];
  const groups: Group[] = [];
  const placed = new Set<ElementCategory>();
  for (const { track, category } of above) {
    if ((counts.get(category) ?? 0) < 2) {
      tracks.push(track);
      continue;
    }
    if (placed.has(category)) continue;
    placed.add(category);
    const group = CATEGORY_GROUPS[category];
    for (const member of above) {
      if (member.category === category) tracks.push({ ...member.track, group: group.id });
    }
    groups.push({
      id: group.id,
      kind: 'video',
      name: group.name,
      collapsed: group.collapsed,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      adjust: {
        pivot: null,
        opacity: fixed(1),
        position: fixed([0, 0]),
        scale: fixed(1),
        rotation: fixed(0),
      },
    });
  }
  return { tracks, groups };
}
