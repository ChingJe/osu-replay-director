// Builders for the tests of the HUD: the look of a video drawn from the element clips of a time
// line, with every clip shown as its transform places it.
import { CLASSIC_THEME } from '@ord/core';
import type { ComponentTheme, LayoutRect } from '@ord/core';
import {
  applyEdit,
  clipLayers,
  elementClipsOf,
  lookKey,
  framePlanAt,
  onePlay,
} from '@ord/core/edit';
import type { EditTimeline, ElementClip, ElementClipType } from '@ord/core/edit';
import { clipLooks } from '../src/playback/video-look.ts';
import type { ElementShown, StackedLook, VideoLook } from '../src/render/types.ts';
import { FACTS, editContext, newTimeline } from './project-fixtures.ts';

/** What of an element clip a test changes. */
export interface ClipChange {
  rect?: LayoutRect | null;
  rotation?: number;
  opacity?: number;
  styleId?: string;
  options?: ElementClip['options'];
  theme?: ComponentTheme;
}

/** A copy of `timeline` with `changes` made to its element clips of each type. */
export function withChanges(
  timeline: EditTimeline,
  changes: Partial<Record<ElementClipType, ClipChange>>,
): EditTimeline {
  const copy = structuredClone(timeline) as EditTimeline;
  for (const clip of elementClipsOf(copy)) {
    const change = changes[clip.type];
    if (change === undefined) continue;
    if (change.rect !== undefined) clip.transform.rect = change.rect;
    if (change.rotation !== undefined) clip.transform.rotation.value = change.rotation;
    if (change.opacity !== undefined) clip.transform.opacity.value = change.opacity;
    if (change.styleId !== undefined) clip.styleId = change.styleId;
    if (change.options !== undefined) clip.options = change.options;
    if (change.theme !== undefined) clip.theme = change.theme;
  }
  return copy;
}

/** The key of the look the first clip of `type` of `timeline` has. */
export function keyOf(timeline: EditTimeline, type: ElementClipType): string {
  return lookKey(elementClipsOf(timeline).find((clip) => clip.type === type)!);
}

/** The key of the part the player's HUD makes of the first clip of `type`: its look and its track. */
export function partOf(timeline: EditTimeline, type: ElementClipType): string {
  return clipLooks(timeline).find((look) => look.type === type)!.key;
}

/** The elements of `timeline` as the video shows them at video time `at`, each clip by its id. */
function shownAt(timeline: EditTimeline, at = 12_000): Map<string, ElementShown> {
  const plan = framePlanAt(
    {
      timeline,
      facts: onePlay(FACTS),
      frameMs: 1000 / 60,
      offline: new Map(),
      resolvedRects: new Map(),
    },
    at,
    at,
  );
  const shown = new Map<string, ElementShown>();
  for (const layer of clipLayers(plan.layers)) {
    if (layer.kind !== 'element') continue;
    shown.set(layer.clipId, {
      look: layer.look,
      track: layer.track,
      anchor: layer.anchor,
      placement: layer.placement,
      opacity: layer.placement.opacity,
      clock: layer.clock,
    });
  }
  return shown;
}

/**
 * The look of the video of `timeline` (the default look's when not given): its clips' looks, every
 * clip shown as the time line places it at any beatmap time.
 */
export function hudLookOf(
  timeline: EditTimeline = newTimeline(),
  extra: Partial<VideoLook> = {},
): VideoLook {
  const shown = shownAt(timeline);
  return { looks: clipLooks(timeline), shown: () => shown, ...extra };
}

/** The same as {@link hudLookOf}, of only the element clips of `types` (the other tracks removed). */
export function soloLookOf(
  types: readonly ElementClipType[],
  changes: Partial<Record<ElementClipType, ClipChange>> = {},
  extra: Partial<VideoLook> = {},
): VideoLook {
  const base = newTimeline();
  const ids = elementClipsOf(base)
    .filter((clip) => !types.includes(clip.type))
    .map((clip) => clip.id);
  const result = applyEdit(base, { op: 'delete', clips: ids, alone: true }, editContext());
  if (!result.ok) throw new Error(result.reason);
  return hudLookOf(withChanges(result.timeline, changes), extra);
}

/** An element clip as the HUD is given it: its look and the box its clip puts it in. */
export interface Added {
  readonly id: string;
  readonly look: StackedLook;
  readonly rect: LayoutRect;
}

export function added(
  id: string,
  type: ElementClipType,
  styleId: string,
  options: StackedLook['options'],
  rect = { x: 100, y: 200, width: 400, height: 100 },
  theme: ComponentTheme = CLASSIC_THEME,
): Added {
  const look = { type, styleId, options, theme };
  const plain = lookKey(look);
  return {
    id,
    look: { ...look, key: `${plain}@0`, look: plain, track: 0, shape: 'horizontal' },
    rect,
  };
}

/** The look of a video whose time line has `clips` on from its start to its end, each in its own box. */
export function videoLook(clips: readonly Added[], extra: Partial<VideoLook> = {}): VideoLook {
  return {
    looks: clips.map((clip) => clip.look),
    shown: (at) =>
      new Map(
        clips.map((clip) => [
          clip.id,
          {
            look: clip.look.look,
            track: clip.look.track,
            anchor: 'auto' as const,
            opacity: 1,
            clock: at ?? 0,
            placement: {
              rect: clip.rect,
              position: [0, 0] as [number, number],
              scale: 1,
              rotation: 0,
              opacity: 1,
              crop: [0, 0, 0, 0] as [number, number, number, number],
            },
          },
        ]),
      ),
    ...extra,
  };
}
