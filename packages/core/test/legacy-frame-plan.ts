// The frame plan as it was made before the choice of clips was separated from the layers (one
// call, one frame time, everything worked out from the time line each time). The tests of the
// planner keep it as the reference its results are compared with.

import { cardLookKey } from '../src/edit/card-look.ts';
import { elementClipFile } from '../src/edit/element-look.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../src/edit/clips.ts';
import type { FrameAdvance } from '../src/edit/plan/advance.ts';
import type { VideoClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { clipLayers } from '../src/edit/frame-plan.ts';
import type { ClipLayer, FramePlan, Layer, Placement, PlanInput } from '../src/edit/frame-plan.ts';
import { replayClipOrigin, replaySession, replayTime } from '../src/edit/replay.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import type { TransitionWindow } from '../src/edit/transition-windows.ts';
import { placementOf } from '../src/edit/plan/placement.ts';
import { clipAt } from '../src/edit/plan/presence.ts';
import { clampMaxWins, ease, fadeBlack, fraction } from '../src/edit/plan/window-math.ts';

type PlayLayer = Extract<ClipLayer, { kind: 'play' }>;

/** What a track draws this frame: a way to make its layers, run once the earlier passes are done. */
interface TrackFrame {
  index: number;
  track: VideoTrack;
  /** Null when the track draws nothing this frame. */
  make: (() => Layer[]) | null;
  /** 1 for tracks without element clips, 2 with: elements wait for the plays' times. */
  pass: 1 | 2;
  layers: Layer[];
}

/** The window of `windows` playing at `frameTime`, if any. */
function playingAt(windows: readonly TransitionWindow[], frameTime: number) {
  return windows.find((w) => w.plays && frameTime >= w.start && frameTime < w.end) ?? null;
}

export function legacyFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline } = input;
  const rate = timeline.clockRate;
  // The replay's extent: one source for what a clip reads and what a transition holds at.
  const range = timeline.playExtent;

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

  /**
   * The clock of a file element's clip: the file's time at the frame. Inside the clip it follows
   * the video's time; in a transition's handle (the frame is outside the clip) it holds the clip's
   * first or last frame, unless the element loops and goes on.
   */
  const mediaClock = (clip: Extract<VideoClip, { kind: 'element' }>, loops: boolean): number => {
    const { inPoint, speed } = clip.media;
    const clock = inPoint + (time - clip.start) * speed;
    const outside = frameTime < clip.start || frameTime >= clip.start + clip.duration;
    if (loops || !outside) return clock;
    const last = inPoint + Math.max(0, clip.duration - input.frameMs) * speed;
    return Math.min(Math.max(clock, inPoint), last);
  };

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
        };
      case 'storyboard':
        return {
          kind: 'storyboard',
          clipId: clip.id,
          track: index,
          placement: place(clip),
          time: clip.inPoint + (time - clip.start) * rate,
          dim: clip.dim,
          frame: clip.frame,
        };
      case 'playfield': {
        const session = replaySession(replayClipOrigin(clip, rate));
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session,
          track: index,
          time: sessionTime(session, replayTime(clip.inPoint, clip.start, time, rate, range)),
          look: clip.look,
          placement: place(clip),
        };
        return layer;
      }
      case 'scene': {
        const sceneDuration = clip.inPoint + clip.duration;
        return {
          kind: 'scene',
          clipId: clip.id,
          track: index,
          scene: clip.scene,
          look: cardLookKey(clip),
          sceneTime: clampMaxWins(clip.inPoint + (time - clip.start), 0, sceneDuration),
          sceneDuration,
          placement: place(clip),
        };
      }
      case 'fail':
        return {
          kind: 'fail',
          clipId: clip.id,
          track: index,
          style: clip.style,
          progress: fraction(time - clip.start, clip.duration),
          placement: place(clip),
        };
      case 'element': {
        // Each reads its own range of the replay, or the result.
        let data: Extract<ClipLayer, { kind: 'element' }>['data'] = { kind: 'result' };
        if (clip.replay !== null) {
          const session = replaySession(replayClipOrigin({ ...clip, replay: clip.replay }, rate));
          const own = replayTime(clip.replay.inPoint, clip.start, time, rate, range);
          data = { kind: 'replay', time: sessionTime(session, own), session };
        }
        const file = elementClipFile(clip);
        const fileName = file === null ? undefined : input.offline.get(file);
        return {
          kind: 'element',
          clipId: clip.id,
          track: index,
          type: clip.type,
          look: lookKey(clip),
          anchor: clip.anchor,
          placement: place(clip),
          clock: MEDIA_ELEMENT_TYPES.includes(clip.type)
            ? mediaClock(clip, clip.options.loop === true)
            : Math.max(0, clip.media.inPoint) + (time - clip.start),
          offline: fileName === undefined ? null : { fileName },
          data,
        };
      }
    }
  };

  /** What `track` shows: its clip, or what its transition at this frame makes of its clips. */
  const trackFrame = (index: number, track: VideoTrack): TrackFrame | null => {
    if (track.disabled) return null;
    const state: TrackFrame = { index, track, make: null, pass: 1, layers: [] };
    const window =
      track.transitions.length === 0
        ? null
        : playingAt(trackTransitions(track, rate, input.frameMs, timeline.playExtent), frameTime);
    if (window === null) {
      const clip = clipAt(track, rate, frameTime);
      if (clip === null) return state;
      state.pass = clip.kind === 'element' ? 2 : 1;
      state.make = () => [clipLayer(index, clip)];
      return state;
    }
    const { transition, left, right } = window;
    const u = fraction(time - window.start, window.end - window.start);
    const one = left ?? right;
    // The clips this frame draws are the window's; on a clip's own edge there is one.
    const clips = [left, right].filter((clip): clip is VideoClip => clip !== null);
    state.pass = clips.some((clip) => clip.kind === 'element') ? 2 : 1;
    if (transition.at.edge !== 'join') {
      const clip = one!;
      if (transition.kind === 'crossDissolve') {
        const mix = transition.at.edge === 'start' ? ease(u) : 1 - ease(u);
        state.make = () => {
          const layer = clipLayer(index, clip);
          layer.placement.opacity *= mix;
          return [layer];
        };
      } else {
        const black = transition.at.edge === 'start' ? 1 - ease(u) : ease(u);
        state.make = () => [clipLayer(index, clip), { kind: 'cover', track: index, black }];
      }
      return state;
    }
    const from = left!;
    const to = right!;
    if (transition.kind === 'crossDissolve') {
      state.make = () => [
        {
          kind: 'dissolve',
          track: index,
          from: clipLayer(index, from),
          to: clipLayer(index, to),
          amount: ease(u),
        },
      ];
    } else {
      // By the frame's time, not the subframe's: no frame shows both clips at full strength.
      const shown = fraction(frameTime - window.start, window.end - window.start) < 0.5 ? from : to;
      state.make = () => [
        clipLayer(index, shown),
        { kind: 'cover', track: index, black: fadeBlack(u) },
      ];
    }
    return state;
  };

  const states = timeline.video.map((track, index) => trackFrame(index, track));
  // Plays first, so that every layer of a session shows the time its play does; then elements.
  for (const pass of [1, 2] as const) {
    for (const state of states) {
      if (state !== null && state.make !== null && state.pass === pass) {
        state.layers = state.make();
      }
    }
  }

  const layers: Layer[] = [];
  for (const state of states) layers.push(...(state?.layers ?? []));
  const durationMs = timelineEnd(timeline);
  return { layers, durationMs };
}

/**
 * What going through the plan's frame needed of it before the plan's choice of clips was kept
 * apart (the compositor read it from the layers): the playbacks the layers read, with the time of
 * the first layer that reads each, and the plays and failure effects, back to front.
 */
export function legacyAdvance(plan: FramePlan): FrameAdvance {
  const reads: FrameAdvance['reads'] = [];
  const stages: FrameAdvance['stages'] = [];
  for (const layer of clipLayers(plan.layers)) {
    const read =
      layer.kind === 'play'
        ? { session: layer.session, time: layer.time }
        : layer.kind === 'element' && layer.data.kind === 'replay'
          ? layer.data
          : null;
    if (read !== null && !reads.some((known) => known.session === read.session)) {
      reads.push({ session: read.session, time: read.time });
    }
  }
  for (const layer of clipLayers(plan.layers)) {
    if (layer.kind === 'play') {
      stages.push({
        kind: 'play',
        session: layer.session,
        look: layer.look,
        rect: layer.placement.rect,
      });
    } else if (layer.kind === 'fail') {
      const { clipId, style, progress } = layer;
      stages.push({ kind: 'fail', clipId, style, progress, rect: layer.placement.rect });
    }
  }
  return { reads, stages };
}

/**
 * The keys of what the layers draw that goes on from one frame to the next: the playbacks (by
 * session) and every element (by id), as `continuingKeys` was.
 */
export function legacyKeys(layers: readonly Layer[]): Set<string> {
  const keys = new Set<string>();
  for (const layer of clipLayers(layers)) {
    if (layer.kind === 'play') keys.add(`session:${layer.session}`);
    else if (layer.kind === 'fail') keys.add(`session:fail:${layer.clipId}`);
    else if (layer.kind === 'element') {
      keys.add(`element:${layer.look}`);
      if (layer.data.kind === 'replay') keys.add(`session:${layer.data.session}`);
    }
  }
  return keys;
}
