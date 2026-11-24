/**
 * The pieces of a time line that belong to element tracks: the folders their tracks go in, and the
 * constructors of tracks and the defaults of clips. A new time line (`buildEditTimeline`) and the
 * edits that add tracks lay them out the same way.
 */

import type { LayoutRect } from '../styles/reference-frame.ts';
import type {
  AudioClip,
  AudioTrack,
  ClipTransform,
  GameStems,
  Group,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import type { ElementCategory } from './element-look.ts';
import { fixed } from './keyframes.ts';
import { NAME_LIMITS } from './limits.ts';

export const CATEGORY_GROUPS: Readonly<
  Record<ElementCategory, { id: string; name: string; collapsed: boolean }>
> = {
  skinHud: { id: 'skin-hud', name: 'Skin HUD', collapsed: true },
  widgets: { id: 'widgets', name: 'Widgets', collapsed: true },
  overlays: { id: 'overlays', name: 'Overlays', collapsed: false },
};

/** A transform at rest in `rect` (null: the style's own place). */
export function restingTransform(rect: LayoutRect | null = null): ClipTransform {
  return {
    rect: rect === null ? null : { ...rect },
    position: fixed([0, 0]),
    scale: fixed(1),
    rotation: fixed(0),
    opacity: fixed(1),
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
    disabled: false,
    clips,
    transitions: [],
  };
}

export function audioTrack(
  id: string,
  name: string,
  clips: AudioClip[],
  volumeDb = 0,
  stems: Readonly<GameStems> = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
): AudioTrack {
  const shared = { id, name: trackName(name), group: null, locked: false };
  return { ...shared, kind: 'audio', muted: false, volumeDb, stems: { ...stems }, clips };
}

/**
 * The element tracks over the playfield track in their order, those of a category with two tracks or
 * more brought together at the place of the category's first track and put in its folder.
 */
export function foldered<T extends { group: string | null }>(
  above: readonly { track: T; category: ElementCategory }[],
): {
  tracks: T[];
  groups: Group[];
} {
  const counts = new Map<ElementCategory, number>();
  for (const { category } of above) counts.set(category, (counts.get(category) ?? 0) + 1);
  const tracks: T[] = [];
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
    });
  }
  return { tracks, groups };
}
