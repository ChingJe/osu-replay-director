/**
 * The frame plan: for each video track the clip it shows, drawn as layers in the tracks' draw
 * order. Pure and deterministic; the caller gives every fact the plan needs (`PlanInput`) and
 * composites what comes back.
 */

import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type { VideoClip, VideoGroup, VideoTrack } from '../edit-timeline.ts';
import type { FramePlan, Layer, Placement, PlanInput } from '../frame-plan.ts';
import { drawOrder, groupPivot } from '../groups.ts';
import { playEnd } from '../play-facts.ts';
import { replayClipOrigin, replaySession, replayTime } from '../replay.ts';
import { fadeToBlack } from './fade.ts';
import { groupFrameAt, placementOf } from './placement.ts';
import type { GroupFrame } from './placement.ts';
import { clipAt } from './presence.ts';
import { clampMaxWins, fraction } from './window-math.ts';

type PlayLayer = Extract<Layer, { kind: 'play' }>;

/** What a track draws this frame. */
interface TrackFrame {
  index: number;
  track: VideoTrack;
  group: VideoGroup | null;
  clip: VideoClip | null;
  /** The layers, in order. */
  layers: Layer[];
}

export function buildFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline, facts } = input;
  const rate = timeline.clockRate;
  const range = { start: facts.play.start, end: playEnd(facts.play) };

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
  const place = (state: TrackFrame, clip: Readonly<VideoClip>): Placement =>
    placementOf(clip, rate, time, frameOf(state.group), () => {
      const group = state.group!;
      let pivot = pivots.get(group.id);
      if (pivot === undefined) {
        pivot = groupPivot(timeline, group.id, time, input.resolvedRects);
        pivots.set(group.id, pivot);
      }
      return [pivot[0], pivot[1]];
    });

  // Which tracks draw, and what each shows.
  const states: (TrackFrame | null)[] = timeline.video.map((track, index) => {
    const group = track.group === null ? null : (groups.get(track.group) ?? null);
    if (track.disabled || group?.disabled === true) return null;
    if (input.preview && (track.hidden || group?.hidden === true)) return null;
    const clip = clipAt(track, rate, frameTime);
    return { index, track, group, clip, layers: [] };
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

  // The plays, failure effects and cards.
  for (const state of states) {
    if (state === null || state.clip === null) continue;
    const { clip } = state;
    switch (clip.kind) {
      case 'background':
        state.layers.push({
          kind: 'background',
          clipId: clip.id,
          track: state.index,
          placement: place(state, clip),
          dim: clip.dim,
          blur: clip.blur,
          colour: clip.colour,
        });
        break;
      case 'playfield': {
        const session = replaySession(replayClipOrigin(clip, rate));
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session,
          track: state.index,
          time: sessionTime(session, replayTime(clip.inPoint, clip.start, time, rate, range)),
          placement: place(state, clip),
        };
        state.layers.push(layer);
        break;
      }
      case 'scene': {
        const sceneDuration = clip.inPoint + clip.duration;
        state.layers.push({
          kind: 'scene',
          clipId: clip.id,
          track: state.index,
          scene: clip.scene,
          sceneTime: clampMaxWins(clip.inPoint + (time - clip.start), clip.inPoint, sceneDuration),
          sceneDuration,
          placement: place(state, clip),
        });
        break;
      }
      case 'fail':
        state.layers.push({
          kind: 'fail',
          clipId: clip.id,
          track: state.index,
          style: clip.style,
          progress: fraction(time - clip.start, clip.duration),
          placement: place(state, clip),
        });
        break;
      case 'element':
        break;
    }
  }

  // Elements: each reads its own range of the replay, or the result.
  for (const state of states) {
    if (state === null || state.clip?.kind !== 'element') continue;
    const clip = state.clip;
    const info = input.elements.get(clip.elementId);
    if (info === undefined) throw new RangeError(`No layout element ${clip.elementId}`);
    let data: Extract<Layer, { kind: 'element' }>['data'] = { kind: 'result' };
    if (clip.replay !== null) {
      const session = replaySession(replayClipOrigin({ ...clip, replay: clip.replay }, rate));
      const own = replayTime(clip.replay.inPoint, clip.start, time, rate, range);
      data = { kind: 'replay', time: sessionTime(session, own), session };
    }
    const asset = info.asset;
    const fileName = asset === null ? undefined : input.offline.get(asset.sha256);
    state.layers.push({
      kind: 'element',
      clipId: clip.id,
      track: state.index,
      elementId: clip.elementId,
      placement: place(state, clip),
      clock: MEDIA_ELEMENT_TYPES.includes(info.type)
        ? clip.media.inPoint + (time - clip.start)
        : null,
      offline: fileName === undefined ? null : { fileName },
      data,
    });
  }

  const layers: Layer[] = [];
  for (const index of drawOrder(timeline)) layers.push(...(states[index]?.layers ?? []));
  const durationMs = timelineEnd(timeline);
  return { layers, fadeToBlack: fadeToBlack(input.range, time, durationMs), durationMs };
}
