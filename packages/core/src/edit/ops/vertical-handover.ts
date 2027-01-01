/** A vertical video's beatmap card and the elements: they come in together, and it hands over to those under it. */

import { BUILTIN_PACKS } from '../../style-packs/builtin/index.ts';
import type { StyleNode } from '../../style-packs/types.ts';
import { ELEMENT_TYPE_INFO } from '../../styles/element-types.ts';
import { REFERENCE_FRAMES } from '../../styles/reference-frame.ts';
import type { LayoutRect } from '../../styles/reference-frame.ts';
import { shown } from '../card-backgrounds.ts';
import { boundsAt, boundsOverClip } from '../clip-bounds.ts';
import type { Bounds } from '../clip-bounds.ts';
import { TIME_EPSILON, clipEnd } from '../clips.ts';
import type {
  EditTimeline,
  ElementClip,
  SceneClip,
  VideoClip,
  VideoTrack,
} from '../edit-timeline.ts';
import { MIN_CLIP_MS, TRANSITION_LIMITS } from '../limits.ts';
import { specAt } from '../rule-transitions.ts';
import { transitionWriter } from '../transition-writer.ts';
import { applyToDraft } from './apply-edit.ts';
import { placeOf, snap, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { trimClip } from './geometry.ts';
import type { EditContext } from './timeline-edit.ts';

/** An overlap with the card up to this, reference pixels, leaves an element in sight. */
const GRAZE = 8;

/** The box of an element that has none of its own; null when its skin places it. */
type BoxOf = (clip: Readonly<ElementClip>) => Readonly<LayoutRect> | null;

/** What each built-in beatmap card for vertical videos stands on; one of two plays fills the frame. */
const PLATES: ReadonlyMap<string, LayoutRect> = new Map(
  BUILTIN_PACKS.flatMap(({ manifest: { id, type, orientation, plays, root } }) => {
    if (type !== 'beatmapCard' || orientation !== 'vertical' || plays === 2) return [];
    const nodes = root[0]!.children as readonly StyleNode[];
    const plate = nodes.find((node) => node.id === 'plate') as unknown as LayoutRect;
    const { x, y, width, height } = plate;
    return [[id, { x, y, width, height }] as const];
  }),
);

/** For a card of another style, whose plate is not known. */
function anyPlate(): LayoutRect {
  const all = [...PLATES.values()];
  const x = Math.min(...all.map((plate) => plate.x));
  const y = Math.min(...all.map((plate) => plate.y));
  const width = Math.max(...all.map((plate) => plate.x + plate.width)) - x;
  const height = Math.max(...all.map((plate) => plate.y + plate.height)) - y;
  return { x, y, width, height };
}

function plateOf(card: Readonly<SceneClip>): Bounds {
  const frame = REFERENCE_FRAMES.vertical;
  const plate = PLATES.get(card.styleId) ?? anyPlate();
  return boundsAt(card.transform, plate, [frame.width / 2, frame.height / 2], 0);
}

const hides = (plate: Bounds, box: Bounds): boolean =>
  Math.min(plate.right, box.right) - Math.max(plate.left, box.left) > GRAZE &&
  Math.min(plate.bottom, box.bottom) - Math.max(plate.top, box.top) > GRAZE;

/** Whether `clip` is an element of the app's on screen from the first frame. */
const opensVideo = (track: VideoTrack, clip: VideoClip): clip is ElementClip =>
  clip.kind === 'element' &&
  !ELEMENT_TYPE_INFO[clip.type].userAdded &&
  clip.start <= TIME_EPSILON &&
  shown(track, clip);

/** The longest Cross Dissolve an element starts the video with; null when none does. */
function elementsWayIn(timeline: Readonly<EditTimeline>): number | null {
  const lengths = timeline.video.flatMap((track) =>
    track.clips.flatMap((clip) => {
      const way = opensVideo(track, clip) ? specAt(track, clip, 'start') : null;
      return way?.kind === 'crossDissolve' ? [way.durationMs] : [];
    }),
  );
  return lengths.length === 0 ? null : Math.max(...lengths);
}

/** Starts each element under `card` half its way out before its end, fading in over that way. */
function startAsCardGoes(
  draft: Draft,
  card: Readonly<SceneClip>,
  outMs: number,
  boxOf: BoxOf,
): void {
  const rate = draft.tl.clockRate;
  const end = clipEnd(card, rate);
  const to = snap(draft, end - outMs / 2);
  const length = Math.min(Math.max(outMs, TRANSITION_LIMITS.min), TRANSITION_LIMITS.max);
  const spec = outMs > 0 ? ({ kind: 'crossDissolve', durationMs: length } as const) : null;
  const plate = plateOf(card);
  const { edge } = transitionWriter(draft.tl);
  for (const track of draft.tl.video) {
    if (track.locked) continue;
    for (const clip of track.clips) {
      if (!opensVideo(track, clip) || clipEnd(clip, rate) - to < MIN_CLIP_MS) continue;
      const box = clip.transform.rect ?? boxOf(clip);
      if (box === null || !hides(plate, boundsOverClip(clip.transform, box, end))) continue;
      touch(draft, clip.id);
      trimClip(draft, clip, 'start', to, 'own');
      edge({ track, clip }, 'start', spec, 'after-card');
    }
  }
}

/**
 * `timeline` with the card `cardId`, which opens it, fading in as the elements do, and the elements
 * under it coming in as it fades out. Doing it again changes nothing.
 */
export function handedOver(
  timeline: Readonly<EditTimeline>,
  context: Readonly<EditContext>,
  cardId: string,
  boxOf: BoxOf,
): EditTimeline {
  const result = applyToDraft(timeline, context, (draft) => {
    const label = 'Start with the play';
    const { clip: card, track } = placeOf(draft, cardId);
    if (card.kind !== 'scene' || track.kind !== 'video' || !shown(track, card)) return { label };
    const wayIn = elementsWayIn(draft.tl);
    const outMs = specAt(track, card, 'end')?.durationMs ?? card.fadeOutMs;
    startAsCardGoes(draft, card, outMs, boxOf);
    const hasWay = card.fadeInMs > 0 || specAt(track, card, 'start') !== null;
    if (wayIn !== null && !hasWay && !track.locked) {
      const way = { kind: 'crossDissolve', durationMs: wayIn } as const;
      transitionWriter(draft.tl).edge({ track, clip: card }, 'start', way, 'intro-in');
    }
    return { label };
  });
  return result.ok ? result.timeline : timeline;
}
