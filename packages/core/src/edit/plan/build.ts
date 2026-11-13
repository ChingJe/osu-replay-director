/**
 * The frame plan: for each video track the clip it shows, drawn as layers in the tracks' draw
 * order. Pure and deterministic; the caller gives every fact the plan needs (`PlanInput`) and
 * composites what comes back.
 */

import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type {
  ElementClip,
  PlayfieldClip,
  VideoClip,
  VideoGroup,
  VideoTrack,
} from '../edit-timeline.ts';
import type { FramePlan, Layer, Placement, PlanInput } from '../frame-plan.ts';
import { drawOrder, groupPivot } from '../groups.ts';
import type { PlayExtent } from '../play-facts.ts';
import { playEnd } from '../play-facts.ts';
import { clipFade, fadeToBlack } from './fade.ts';
import { groupFrameAt, placementOf } from './placement.ts';
import type { GroupFrame } from './placement.ts';
import { clipAt } from './presence.ts';
import { clampMaxWins, fraction } from './window-math.ts';

type PlayLayer = Extract<Layer, { kind: 'play' }>;
type ElementData = Extract<Layer, { kind: 'element' }>['data'];

/** What a track draws this frame, and what a clip that follows the track reads from it. */
interface TrackFrame {
  index: number;
  track: VideoTrack;
  group: VideoGroup | null;
  clip: VideoClip | null;
  /** The layers, in order; element layers are added once every track's clip is known. */
  layers: Layer[];
  /** The play layer, when the track shows a play. */
  play: PlayLayer | null;
  /** Whether the track shows a card. */
  card: boolean;
}

/** The beatmap time `clip` plays at video time `t`, held at the edges of the play. */
function playTime(
  clip: Readonly<PlayfieldClip>,
  t: number,
  clockRate: number,
  play: Readonly<PlayExtent>,
): number {
  return clampMaxWins(clip.inPoint + (t - clip.start) * clockRate, play.start, playEnd(play));
}

export function buildFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline, facts } = input;
  const rate = timeline.clockRate;
  const play = facts.play;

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
    return { index, track, group, clip, layers: [], play: null, card: false };
  });

  // The layers that do not read another track: plays, failure effects, cards.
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
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session: clip.id,
          track: state.index,
          time: playTime(clip, time, rate, play),
          placement: place(state, clip),
        };
        state.layers.push(layer);
        state.play = layer;
        break;
      }
      case 'scene': {
        const sceneDuration = clip.inPoint + clip.duration;
        state.card = true;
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

  const order = drawOrder(timeline);

  // The play an element that follows nothing reads: the front-most one of the frame.
  let primary: TrackFrame | null = null;
  for (let at = order.length - 1; at >= 0 && primary === null; at--) {
    const state = states[order[at]!];
    if (state?.play != null) primary = state;
  }

  const trackIndex = new Map(timeline.video.map((track, index) => [track.id, index]));
  const pending: { data: Extract<ElementData, { kind: 'live' }>; layer: PlayLayer }[] = [];
  for (const state of states) {
    if (state === null || state.clip?.kind !== 'element') continue;
    const clip: ElementClip = state.clip;
    const info = input.elements.get(clip.elementId);
    if (info === undefined) throw new RangeError(`No layout element ${clip.elementId}`);
    let data: ElementData;
    // The fades of the picture the clip follows: the element is part of that picture.
    let fade = 1;
    if (clip.follows === null) {
      data = followData(primary, pending);
    } else {
      const followed = states[trackIndex.get(clip.follows) ?? -1];
      if (followed == null || followed.clip === null) continue;
      fade = clipFade(followed.clip, rate, time);
      if (followed.play !== null) {
        data = followData(followed, pending);
      } else if (followed.card) {
        data = { kind: 'result' };
      } else {
        // A failure effect (the HUD is hidden during it).
        continue;
      }
    }
    const asset = info.asset;
    const fileName = asset === null ? undefined : input.offline.get(asset.sha256);
    const placement = place(state, clip);
    if (fade !== 1) placement.opacity *= fade;
    state.layers.push({
      kind: 'element',
      clipId: clip.id,
      track: state.index,
      elementId: clip.elementId,
      placement,
      clock: MEDIA_ELEMENT_TYPES.includes(info.type)
        ? clip.media.inPoint + (time - clip.start)
        : null,
      offline: fileName === undefined ? null : { fileName },
      data,
    });
  }

  const layers: Layer[] = [];
  const indexOf = new Map<Layer, number>();
  for (const index of order) {
    for (const layer of states[index]?.layers ?? []) {
      indexOf.set(layer, layers.length);
      layers.push(layer);
    }
  }
  for (const { data, layer } of pending) data.play = indexOf.get(layer)!;
  const durationMs = timelineEnd(timeline);
  return { layers, fadeToBlack: fadeToBlack(input.range, time, durationMs), durationMs };
}

/** The data of an element that reads `from`'s play (`result` when there is none); the layer's index is filled in last. */
function followData(
  from: TrackFrame | null,
  pending: { data: Extract<ElementData, { kind: 'live' }>; layer: PlayLayer }[],
): ElementData {
  if (from?.play == null) return { kind: 'result' };
  const data: Extract<ElementData, { kind: 'live' }> = { kind: 'live', play: -1 };
  pending.push({ data, layer: from.play });
  return data;
}
