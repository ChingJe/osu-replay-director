/**
 * The frame plan: for each video track the clip it shows (or the two a transition mixes), drawn as
 * layers in the tracks' draw order. Pure and deterministic; the caller gives every fact the plan
 * needs (`PlanInput`) and composites what comes back. Each track reads only itself.
 */

import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type { VideoClip, VideoGroup, VideoTrack } from '../edit-timeline.ts';
import type { ClipLayer, FramePlan, Layer, Placement, PlanInput } from '../frame-plan.ts';
import { drawOrder, groupPivot } from '../groups.ts';
import { replayClipOrigin, replaySession, replayTime } from '../replay.ts';
import { trackTransitions } from '../transition-windows.ts';
import type { TransitionWindow } from '../transition-windows.ts';
import { fadeToBlack } from './fade.ts';
import { groupFrameAt, placementOf } from './placement.ts';
import type { GroupFrame } from './placement.ts';
import { clipAt } from './presence.ts';
import { clampMaxWins, ease, fadeBlack, fraction } from './window-math.ts';

type PlayLayer = Extract<ClipLayer, { kind: 'play' }>;

/** What a track draws this frame: a way to make its layers, run once the earlier passes are done. */
interface TrackFrame {
  index: number;
  track: VideoTrack;
  group: VideoGroup | null;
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

export function buildFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline } = input;
  const rate = timeline.clockRate;
  // The replay's extent: one source for what a clip reads and what a transition holds at.
  const range = timeline.playExtent;

  const groups = new Map<string, VideoGroup>();
  for (const group of timeline.groups) if (group.kind === 'video') groups.set(group.id, group);
  const frames = new Map<string, GroupFrame>();
  const pivots = new Map<string, [number, number]>();
  const frameOf = (group: VideoGroup | null): GroupFrame | null => {
    if (group === null) return null;
    let frame = frames.get(group.id);
    if (frame === undefined) {
      frame = groupFrameAt(group, time);
      frames.set(group.id, frame);
    }
    return frame;
  };
  /** The placement of `clip` at the frame's time. */
  const place = (group: VideoGroup | null, clip: Readonly<VideoClip>): Placement =>
    placementOf(clip, rate, time, frameOf(group), () => {
      let pivot = pivots.get(group!.id);
      if (pivot === undefined) {
        pivot = groupPivot(timeline, group!.id, time, input.resolvedRects);
        pivots.set(group!.id, pivot);
      }
      return [pivot[0], pivot[1]];
    });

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
    const { inPoint } = clip.media;
    const clock = inPoint + (time - clip.start);
    const outside = frameTime < clip.start || frameTime >= clip.start + clip.duration;
    if (loops || !outside) return clock;
    const last = inPoint + Math.max(0, clip.duration - input.frameMs);
    return Math.min(Math.max(clock, inPoint), last);
  };

  /** The layer of `clip` at the frame's time, drawn past its ends where a transition asks (held there). */
  const clipLayer = (index: number, group: VideoGroup | null, clip: VideoClip): ClipLayer => {
    switch (clip.kind) {
      case 'background':
        return {
          kind: 'background',
          clipId: clip.id,
          track: index,
          placement: place(group, clip),
          dim: clip.dim,
          blur: clip.blur,
          colour: clip.colour,
        };
      case 'playfield': {
        const session = replaySession(replayClipOrigin(clip, rate));
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session,
          track: index,
          time: sessionTime(session, replayTime(clip.inPoint, clip.start, time, rate, range)),
          placement: place(group, clip),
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
          sceneTime: clampMaxWins(clip.inPoint + (time - clip.start), 0, sceneDuration),
          sceneDuration,
          placement: place(group, clip),
        };
      }
      case 'fail':
        return {
          kind: 'fail',
          clipId: clip.id,
          track: index,
          style: clip.style,
          progress: fraction(time - clip.start, clip.duration),
          placement: place(group, clip),
        };
      case 'element': {
        // Each reads its own range of the replay, or the result.
        const info = input.elements.get(clip.elementId);
        if (info === undefined) throw new RangeError(`No layout element ${clip.elementId}`);
        let data: Extract<ClipLayer, { kind: 'element' }>['data'] = { kind: 'result' };
        if (clip.replay !== null) {
          const session = replaySession(replayClipOrigin({ ...clip, replay: clip.replay }, rate));
          const own = replayTime(clip.replay.inPoint, clip.start, time, rate, range);
          data = { kind: 'replay', time: sessionTime(session, own), session };
        }
        const asset = info.asset;
        const fileName = asset === null ? undefined : input.offline.get(asset.sha256);
        return {
          kind: 'element',
          clipId: clip.id,
          track: index,
          elementId: clip.elementId,
          placement: place(group, clip),
          clock: MEDIA_ELEMENT_TYPES.includes(info.type)
            ? mediaClock(clip, info.loop === true)
            : null,
          offline: fileName === undefined ? null : { fileName },
          data,
        };
      }
    }
  };

  /** What `track` shows: its clip, or what its transition at this frame makes of its clips. */
  const trackFrame = (index: number, track: VideoTrack): TrackFrame | null => {
    const group = track.group === null ? null : (groups.get(track.group) ?? null);
    if (track.disabled || group?.disabled === true) return null;
    if (input.preview && (track.hidden || group?.hidden === true)) return null;
    const state: TrackFrame = { index, track, group, make: null, pass: 1, layers: [] };
    const window =
      track.transitions.length === 0
        ? null
        : playingAt(trackTransitions(track, rate, input.frameMs, timeline.playExtent), frameTime);
    if (window === null) {
      const clip = clipAt(track, rate, frameTime);
      if (clip === null) return state;
      state.pass = clip.kind === 'element' ? 2 : 1;
      state.make = () => [clipLayer(index, group, clip)];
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
          const layer = clipLayer(index, group, clip);
          layer.placement.opacity *= mix;
          return [layer];
        };
      } else {
        const black = transition.at.edge === 'start' ? 1 - ease(u) : ease(u);
        state.make = () => [clipLayer(index, group, clip), { kind: 'cover', track: index, black }];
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
          from: clipLayer(index, group, from),
          to: clipLayer(index, group, to),
          amount: ease(u),
        },
      ];
    } else {
      // By the frame's time, not the subframe's: no frame shows both clips at full strength.
      const shown = fraction(frameTime - window.start, window.end - window.start) < 0.5 ? from : to;
      state.make = () => [
        clipLayer(index, group, shown),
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
  for (const index of drawOrder(timeline)) layers.push(...(states[index]?.layers ?? []));
  const durationMs = timelineEnd(timeline);
  return { layers, fadeToBlack: fadeToBlack(input.range, time, durationMs), durationMs };
}
