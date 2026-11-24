/**
 * The looks of the cards on a time line. Every card clip owns its style and options; the project
 * and the layout presets keep one look per kind of card, which is what a card placed without a
 * look of its own takes. These read the clips only.
 */

import { copyData } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../scenes/scene-styles.ts';
import type { EditTimeline, ElementClip, SceneClip } from './edit-timeline.ts';
import { lookKey } from './element-look.ts';

/** Every card clip of the time line, track by track (enabled or not). */
export function cardClipsOf(timeline: Pick<EditTimeline, 'video'>): SceneClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is SceneClip => clip.kind === 'scene'),
  );
}

/** The key of a card's look (see `lookKey`): its scene, style and options. */
export function cardLookKey(
  card: Readonly<Pick<SceneClip, 'scene' | 'styleId' | 'options'>>,
): string {
  return lookKey({ type: card.scene, styleId: card.styleId, options: card.options });
}

/** Every clip that has a style and options of its own, the element clips and the cards (enabled or not). */
export function styledClipsOf(timeline: Pick<EditTimeline, 'video'>): (ElementClip | SceneClip)[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip | SceneClip => clip.kind === 'element' || clip.kind === 'scene',
    ),
  );
}

/**
 * The card of `kind` that starts first (a disabled one counts, as in the time line's structure);
 * of two that start together, the one on the lower track. Null when there is none.
 */
export function firstCardOf(
  timeline: Pick<EditTimeline, 'video'>,
  kind: SceneKind,
): SceneClip | null {
  let first: SceneClip | null = null;
  for (const clip of cardClipsOf(timeline)) {
    // Tracks are listed from the lowest, so a later clip only wins by starting strictly earlier.
    if (clip.scene === kind && (first === null || clip.start < first.start)) first = clip;
  }
  return first;
}

/**
 * The look of each kind of card: that of its first card (`firstCardOf`), as stored; `fallback`'s
 * for a kind with no card on the time line. Copies, sharing nothing with the time line.
 */
export function cardLooksOf(
  timeline: Pick<EditTimeline, 'video'>,
  fallback: Readonly<Record<SceneKind, Readonly<SceneChoice>>>,
): Record<SceneKind, SceneChoice> {
  const looks = {} as Record<SceneKind, SceneChoice>;
  for (const kind of SCENE_KINDS) {
    const { styleId, options } = firstCardOf(timeline, kind) ?? fallback[kind];
    looks[kind] = { styleId, options: copyData(options) as SceneChoice['options'] };
  }
  return looks;
}
