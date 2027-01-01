/**
 * The frame plan: for each video track the clip it shows (or the two a transition mixes), drawn as
 * layers in the tracks' draw order. Pure and deterministic; the caller gives every fact the plan
 * needs (`PlanInput`) and composites what comes back. Each track reads only itself.
 *
 * Which clips a frame shows is `selectFrame`'s; this makes their layers at a time (a subframe's),
 * so that the choice can be made once for the subframes of a frame.
 */

import type { Vec2 } from '../../types.ts';
import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type { ElementClip, SceneClip, VideoClip } from '../edit-timeline.ts';
import { cardLookKey } from '../card-look.ts';
import { failSpans, storyboardTime } from '../fail-clock.ts';
import type { FailSpan } from '../fail-clock.ts';
import { elementClipFile } from '../element-look.ts';
import { lookKey, ownValuesOf } from '../clip-look.ts';
import type { OwnValues } from '../clip-look.ts';
import type {
  ClipLayer,
  FramePlan,
  Layer,
  PictureShift,
  Placement,
  PlanInput,
  ReplayData,
  SideData,
} from '../frame-plan.ts';
import {
  finalFromOfClip,
  needsPlayback,
  readsReplay,
  replayInPoint,
  replaySession,
  replayTime,
} from '../replay.ts';
import type { ReplayClip } from '../replay.ts';
import { comparesPlays, extentOf, playField, playOf, sidesOf } from '../plays.ts';
import type { PlayNumber } from '../plays.ts';
import { showsFinalTag } from '../final-tag.ts';
import { behindLayers } from './card-behind.ts';
import { cardTimedLength } from './card-timing.ts';
import { cursorShiftAt, pictureShiftOf } from './follow.ts';
import { effectLength } from './held-failures.ts';
import { placementOf } from './placement.ts';
import { selectFrame, windowsCache } from './select.ts';
import type { FrameSelection, TrackPick } from './select.ts';
import { clampMaxWins, ease, fadeBlack, fraction } from './window-math.ts';

type PlayLayer = Extract<ClipLayer, { kind: 'play' }>;

function ownField(clip: Readonly<ElementClip | SceneClip>): { own?: OwnValues } {
  const own = ownValuesOf(clip);
  return own === undefined ? {} : { own };
}

/**
 * The plan of the frame at `frameTime`, as drawn at `time` (a subframe's), given the picks the
 * frame has (`selectFrame`).
 */
export function planOfSelection(
  input: Readonly<PlanInput>,
  picks: FrameSelection,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline } = input;
  const rate = timeline.clockRate;

  // The failure effects a storyboard's clock follows, worked out for the first storyboard layer.
  let spans: FailSpan[] | null = null;
  /** The failure effects' spans, found the first time a storyboard clip needs them. */
  const failSpansOnce = (): FailSpan[] => {
    spans ??= failSpans(timeline);
    return spans;
  };

  let shift: Vec2 | null = null;
  const pictureShift = (follow: number): PictureShift => {
    shift ??= cursorShiftAt(timeline, input.facts, time);
    return pictureShiftOf(shift, follow);
  };

  /** The placement of `clip` at the frame's time. */
  const place = (clip: Readonly<VideoClip>): Placement => placementOf(clip, rate, time);

  // The beatmap time each session is at this frame: every layer reading a session shows the
  // same time, so that the session is brought there once.
  const sessionTimes = new Map<string, number>();
  const sessionTime = (session: string, own: number): number => {
    const known = sessionTimes.get(session);
    if (known !== undefined) return known;
    sessionTimes.set(session, own);
    return own;
  };

  /** What a clip over the plays reads of the replay of `play` at the frame's time. */
  const readAt = (clip: Readonly<ReplayClip>, play: PlayNumber = playOf(clip)): ReplayData => {
    const session = replaySession(clip, rate, play);
    const range = extentOf(timeline, play);
    const own = replayTime(replayInPoint(clip), clip.start, time, rate, range);
    return {
      kind: 'replay',
      time: sessionTime(session, own),
      session,
      ...playField(play),
    };
  };

  /** As `readAt`, for an element: with the time its numbers glide at once that passes the end. */
  const elementReadAt = (clip: Readonly<ReplayClip>, play: PlayNumber): ReplayData => {
    const data = readAt(clip, play);
    const past = replayInPoint(clip) + (time - clip.start) * rate;
    return past > extentOf(timeline, play).end ? { ...data, glideTime: past } : data;
  };

  const sidesAt = (clip: Readonly<ElementClip | SceneClip>): [SideData, SideData] => {
    const reads = needsPlayback(clip, finalFromOfClip(input.facts, timeline, clip));
    const sideOf = (play: PlayNumber): SideData => {
      if (!reads) return { kind: 'result', ...playField(play) };
      const data = elementReadAt(clip, play);
      return { ...data, glideTime: data.glideTime ?? data.time };
    };
    const [left, right] = sidesOf(clip);
    return [sideOf(left), sideOf(right)];
  };

  /**
   * The clock of a file element's clip: the file's time at the frame. Inside the clip it follows
   * the video's time; in a transition's handle (the frame is outside the clip) it holds the clip's
   * first or last frame, unless the element loops and goes on.
   */
  const mediaClock = (clip: ElementClip, loops: boolean): number => {
    const { inPoint, speed } = clip.media;
    const clock = inPoint + (time - clip.start) * speed;
    const outside = frameTime < clip.start || frameTime >= clip.start + clip.duration;
    if (loops || !outside) return clock;
    const last = inPoint + Math.max(0, clip.duration - input.frameMs) * speed;
    return Math.min(Math.max(clock, inPoint), last);
  };

  /**
   * The clock of an element: a file's, or the clip's own time for the moving pictures any other
   * element shows. A clip made longer to its left has a negative in point and still starts at 0.
   */
  const elementClock = (clip: ElementClip): number =>
    MEDIA_ELEMENT_TYPES.includes(clip.type)
      ? mediaClock(clip, clip.options.loop === true)
      : Math.max(0, clip.media.inPoint) + (time - clip.start);

  /** The layer of `clip` at the frame's time, drawn past its ends where a transition asks (held there). */
  const clipLayer = (index: number, clip: VideoClip): ClipLayer => {
    switch (clip.kind) {
      case 'background':
        return {
          kind: 'background',
          clipId: clip.id,
          track: index,
          placement: place(clip),
          dim: clip.dim,
          blur: clip.blur,
          colour: clip.colour,
          ...(clip.follow ? { follow: pictureShift(clip.follow) } : {}),
        };
      case 'storyboard':
        return {
          kind: 'storyboard',
          clipId: clip.id,
          track: index,
          placement: place(clip),
          time: storyboardTime(clip, time, rate, failSpansOnce()),
          dim: clip.dim,
          frame: clip.frame,
          ...(clip.part === undefined ? {} : { part: clip.part }),
          ...(clip.skinId === undefined
            ? {}
            : {
                skin: {
                  skinId: clip.skinId,
                  ignoreBeatmapSkin: clip.ignoreBeatmapSkin ?? false,
                },
              }),
        };
      case 'playfield': {
        const session = replaySession(clip, rate);
        const range = extentOf(timeline, playOf(clip));
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session,
          ...playField(playOf(clip)),
          track: index,
          time: sessionTime(session, replayTime(clip.inPoint, clip.start, time, rate, range)),
          look: clip.look,
          placement: place(clip),
        };
        return layer;
      }
      case 'scene': {
        const sceneDuration = clip.inPoint + clip.duration;
        const timedLength = cardTimedLength(timeline.video, clip, input.styles);
        return {
          kind: 'scene',
          clipId: clip.id,
          track: index,
          scene: clip.scene,
          look: cardLookKey(clip),
          ...ownField(clip),
          sceneTime: clampMaxWins(clip.inPoint + (time - clip.start), 0, sceneDuration),
          sceneDuration,
          ...(timedLength > sceneDuration ? { timedLength } : {}),
          placement: place(clip),
          ...(needsPlayback(clip, finalFromOfClip(input.facts, timeline, clip))
            ? { data: readAt(clip) }
            : {}),
          ...(comparesPlays(clip) ? { sides: sidesAt(clip) } : {}),
          ...(showsFinalTag(timeline, clip, input.facts) ? { finalTag: true as const } : {}),
        };
      }
      case 'fail':
        return {
          kind: 'fail',
          clipId: clip.id,
          ...playField(playOf(clip)),
          track: index,
          progress: fraction(time - clip.start, effectLength(timeline, clip)),
          placement: place(clip),
        };
      case 'element': {
        // Each reads its own range of the replay, or the result.
        const data = readsReplay(clip)
          ? elementReadAt(clip, playOf(clip))
          : ({ kind: 'result' } as const);
        const file = elementClipFile(clip, input.styles);
        const fileName = file === null ? undefined : input.offline.get(file);
        return {
          kind: 'element',
          clipId: clip.id,
          ...playField(playOf(clip)),
          track: index,
          type: clip.type,
          look: lookKey(clip),
          ...ownField(clip),
          anchor: clip.anchor,
          placement: place(clip),
          // A file goes on from its start past its end only with the Loop option; otherwise it
          // holds its last frame.
          clock: elementClock(clip),
          offline: fileName === undefined ? null : { fileName },
          data,
          ...(comparesPlays(clip) ? { sides: sidesAt(clip) } : {}),
        };
      }
    }
  };

  const drawn = (index: number, clip: VideoClip, mix = 1): Layer[] => {
    const layer = clipLayer(index, clip);
    layer.placement.opacity *= mix;
    return [...behindLayers(index, [{ clip, layer, share: 1 }]), layer];
  };

  /** The layers of a pick; the window's progress `u` is the subframe's. */
  const makeLayers = (pick: TrackPick): Layer[] => {
    const { index } = pick;
    if (pick.kind === 'clip') return drawn(index, pick.clip);
    const { window } = pick;
    const { transition } = window;
    const u = fraction(time - window.start, window.end - window.start);
    if (pick.kind === 'edge') {
      const { clip } = pick;
      if (transition.kind === 'crossDissolve') {
        const mix = transition.at.edge === 'start' ? ease(u) : 1 - ease(u);
        return drawn(index, clip, mix);
      }
      const black = transition.at.edge === 'start' ? 1 - ease(u) : ease(u);
      return [...drawn(index, clip), { kind: 'cover', track: index, black }];
    }
    if (transition.kind === 'crossDissolve') {
      const amount = ease(u);
      const from = clipLayer(index, pick.from);
      const to = clipLayer(index, pick.to);
      return [
        ...behindLayers(index, [
          { clip: pick.from, layer: from, share: 1 - amount },
          { clip: pick.to, layer: to, share: amount },
        ]),
        { kind: 'dissolve', track: index, from, to, amount },
      ];
    }
    return [...drawn(index, pick.shown), { kind: 'cover', track: index, black: fadeBlack(u) }];
  };

  const made: Layer[][] = [];
  // Plays first, so that every layer of a session shows the time its play does; then elements.
  for (const pass of [1, 2] as const) {
    for (const pick of picks) {
      if (pick !== null && pick.pass === pass) made[pick.index] = makeLayers(pick);
    }
  }

  const layers: Layer[] = [];
  // Track order is draw order: index 0 is at the back, the last track in front.
  for (const group of made) if (group !== undefined) layers.push(...group);
  const durationMs = timelineEnd(timeline);
  return { layers, durationMs };
}

/**
 * The plan of the frame at `time`, whose own time is `frameTime`: the choice of clips, then their
 * layers.
 */
export function buildFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const picks = selectFrame(input, windowsCache(input), frameTime);
  return planOfSelection(input, picks, time, frameTime);
}
