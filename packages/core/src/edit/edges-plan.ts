import type { ElementType } from '../styles/element-types.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import { boundsAt, boundsOverClip } from './clip-bounds.ts';
import type { Bounds } from './clip-bounds.ts';
import { lookKey } from './clip-look.ts';
import { clipDuration, MEDIA_ELEMENT_TYPES } from './clips.ts';
import { freeArea, reachesCovered } from './covered-sides.ts';
import type { CoveredArea } from './covered-sides.ts';
import type { Crop, EditTimeline, PlayfieldClip, Vec2 } from './edit-timeline.ts';
import { cropAt, fixed } from './keyframes.ts';
import { drawnPlayfieldBox } from './playfield-box.ts';
import type { VideoClip } from './edit-timeline.ts';
import { MIDDLE_PICTURE } from './vertical-frame.ts';

/** What moving the elements to the edges comes to; clips are named by their ids. */
export interface EdgesPlan {
  /** How far down each clip that moves goes, reference pixels. */
  readonly moves: ReadonlyMap<string, number>;
  /** Left where they are, wholly in the covered part: there is no room for them. */
  readonly stays: readonly string[];
  readonly locked: readonly string[];
  /** Reaching into what is covered beside them, where they stand after the move. */
  readonly beside: readonly string[];
  /** The sides that do not fit; null: it does. */
  readonly tooTall: Readonly<Record<Side, TooTall | null>>;
}

export interface TooTall {
  /** Reference pixels. */
  readonly by: number;
  readonly clips: readonly string[];
  /** Those of `clips` that were at the play or over it before, which keeps the side from moving. */
  readonly touching: readonly string[];
}

/** Reference pixels nobody sees: less than this is no move, and no lack of room. */
const NOTHING = 0.5;
const FRAME = REFERENCE_FRAMES.vertical;

type Side = 'above' | 'below';

interface Placed {
  readonly id: string;
  readonly bounds: Bounds;
  readonly side: Side;
  readonly locked: boolean;
  readonly shown: boolean;
}

function seenClips<T extends Pick<VideoClip, 'disabled'>>(track: {
  readonly disabled: boolean;
  readonly clips: readonly T[];
}): T[] {
  return track.disabled ? [] : track.clips.filter(({ disabled }) => !disabled);
}

/** A horizontal picture made smaller is cut to its frame: what is in that is part of the picture. */
function isHorizontalPicture(clip: Readonly<PlayfieldClip>): boolean {
  const [, top, , bottom] = cropAt(clip.transform.crop, 0);
  const least = MIDDLE_PICTURE.y / FRAME.height - 1e-6;
  return top >= least && bottom >= least;
}

function areaOfPlay(
  clip: Readonly<PlayfieldClip>,
  boxes: ReadonlyMap<string, LayoutRect>,
): Bounds[] {
  const box = clip.transform.rect ?? boxes.get('playfield');
  if (box === undefined) return [];
  const { transform } = clip;
  const centre: Vec2 = [box.x + box.width / 2, box.y + box.height / 2];
  if (isHorizontalPicture(clip)) return [boundsAt(transform, FRAME, centre, 0)];
  // The crop is of the whole picture, not of the box the play is in.
  const whole = { ...transform, crop: fixed<Crop>([0, 0, 0, 0]) };
  return [boundsAt(whole, drawnPlayfieldBox(box), centre, 0)];
}

/** The upright box around all the plays shown, each where it starts; null when none is. */
function areaOfPlays(
  timeline: Readonly<EditTimeline>,
  boxes: ReadonlyMap<string, LayoutRect>,
): Bounds | null {
  const areas = timeline.video
    .flatMap(seenClips)
    .flatMap((clip) => (clip.kind === 'playfield' ? areaOfPlay(clip, boxes) : []));
  if (areas.length === 0) return null;
  return {
    left: Math.min(...areas.map(({ left }) => left)),
    top: Math.min(...areas.map(({ top }) => top)),
    right: Math.max(...areas.map(({ right }) => right)),
    bottom: Math.max(...areas.map(({ bottom }) => bottom)),
  };
}

// The skip button is in the corner of the game's screen, as large as its skin draws it.
const NOT_MOVED: readonly ElementType[] = [...MEDIA_ELEMENT_TYPES, 'skip'];

function elementsBeside(
  timeline: Readonly<EditTimeline>,
  boxes: ReadonlyMap<string, LayoutRect>,
  play: Bounds,
): Placed[] {
  return timeline.video.flatMap((track) =>
    track.clips.flatMap((clip): Placed[] => {
      if (clip.kind !== 'element' || NOT_MOVED.includes(clip.type)) return [];
      const box = clip.transform.rect ?? boxes.get(lookKey(clip));
      if (box === undefined) return [];
      const bounds = boundsOverClip(clip.transform, box, clipDuration(clip, timeline.clockRate));
      const middle = (bounds.top + bounds.bottom) / 2;
      if (middle >= play.top && middle <= play.bottom) return [];
      return [
        {
          id: clip.id,
          bounds,
          side: middle < play.top ? 'above' : 'below',
          locked: track.locked,
          shown: !track.disabled && !clip.disabled,
        },
      ];
    }),
  );
}

interface SidePlan {
  readonly move: number;
  readonly stays: readonly string[];
  readonly tooTall: TooTall | null;
}

/** Distances count away from the play, so that both sides are one rule. */
function planSide(group: readonly Placed[], side: Side, play: Bounds, free: LayoutRect): SidePlan {
  if (group.length === 0) return { move: 0, stays: [], tooTall: null };
  const up = side === 'above';
  const line = up ? -free.y : free.y + free.height;
  const field = up ? -play.top : play.bottom;
  const inner = ({ bounds }: Placed): number => (up ? -bounds.bottom : bounds.top);
  const outer = ({ bounds }: Placed): number => (up ? -bounds.top : bounds.bottom);
  const outward = group.toSorted((a, b) => outer(b) - outer(a));
  const covered = outward.filter((element) => inner(element) >= line);
  const tries = Array.from(
    { length: Math.min(covered.length, group.length - 1) + 1 },
    (_, count) => {
      const stays = covered.slice(0, count);
      const rest = outward.filter((element) => !stays.includes(element));
      const out = line - Math.max(...rest.map(outer));
      const room = Math.max(0, Math.min(...rest.map(inner)) - field);
      return { stays: stays.map(({ id }) => id), rest, out, room, lacks: -out - room };
    },
  );
  // The elements an earlier move left behind stay there, though the others gave way since.
  const there = tries.find(({ out }) => Math.abs(out) < NOTHING);
  const fitting = there ?? tries.find(({ lacks }) => lacks < NOTHING);
  // Leaving all but one behind would only pull the last from the others.
  const taken = fitting ?? tries[covered.length === group.length ? 0 : tries.length - 1]!;
  const out = Math.max(taken.out, -taken.room);
  const move = Math.abs(out) < NOTHING ? 0 : Math.round((up ? -out : out) * 100) / 100;
  return {
    move,
    stays: taken.stays,
    tooTall:
      fitting === undefined
        ? {
            by: Math.ceil(taken.lacks),
            clips: taken.rest.map(({ id }) => id),
            touching: taken.rest
              .filter((element) => inner(element) - field < NOTHING)
              .map(({ id }) => id),
          }
        : null,
  };
}

/**
 * What moves when the elements above the play go to the top edge of what `covered` leaves free and
 * those below it to the bottom edge, each side as one: over the whole video, whenever they show.
 */
export function edgesPlan(
  timeline: Readonly<EditTimeline>,
  covered: CoveredArea,
  boxes: ReadonlyMap<string, LayoutRect>,
): EdgesPlan {
  const play = areaOfPlays(timeline, boxes);
  const elements = play === null ? [] : elementsBeside(timeline, boxes, play);
  const free = freeArea(covered);
  const counted = elements.filter(({ locked, shown }) => shown && !locked);
  const plan = (side: Side): SidePlan =>
    play === null
      ? { move: 0, stays: [], tooTall: null }
      : planSide(
          counted.filter((element) => element.side === side),
          side,
          play,
          free,
        );
  const plans = { above: plan('above'), below: plan('below') };
  const stays = new Set([...plans.above.stays, ...plans.below.stays]);
  const ids = (some: readonly Placed[]): string[] => some.map(({ id }) => id);
  const moves = new Map(
    elements
      .filter(({ id, side, locked }) => !locked && !stays.has(id) && plans[side].move !== 0)
      .map(({ id, side }) => [id, plans[side].move]),
  );
  return {
    moves,
    stays: ids(elements.filter(({ id }) => stays.has(id))),
    locked: ids(elements.filter(({ locked }) => locked)),
    beside: ids(
      counted.filter(({ id, bounds }) => {
        const down = moves.get(id) ?? 0;
        const after = { ...bounds, top: bounds.top + down, bottom: bounds.bottom + down };
        return reachesCovered(after, covered, NOTHING);
      }),
    ),
    tooTall: { above: plans.above.tooTall, below: plans.below.tooTall },
  };
}

/** Null when there is something to move. */
export function edgesRefusal({ moves, tooTall }: EdgesPlan): string | null {
  if (moves.size > 0) return null;
  return tooTall.above !== null || tooTall.below !== null
    ? 'No room: the elements already touch the gameplay'
    : 'Already at the edges';
}
