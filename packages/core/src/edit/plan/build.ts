/**
 * The frame plan: for each video track the clip (or the two clips of a transition's window) it
 * shows, drawn as layers in the tracks' draw order. Pure and deterministic; the caller gives every
 * fact the plan needs (`PlanInput`) and composites what comes back.
 */

import { MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type { VideoClip, VideoGroup, VideoTrack } from '../edit-timeline.ts';
import type { FramePlan, Layer, Placement, PlanInput } from '../frame-plan.ts';
import { drawOrder, groupPivot } from '../groups.ts';
import type { HudBlend } from '../play-facts.ts';
import { trackJoins } from '../transition.ts';
import { clipFade, fadeToBlack } from './fade.ts';
import { hudBlendOf } from './hud.ts';
import { groupFrameAt, placementOf } from './placement.ts';
import type { GroupFrame } from './placement.ts';
import { presenceAt } from './presence.ts';
import type { Presence } from './presence.ts';
import { clamp, fraction } from './window-math.ts';
import { playTime, windowLayers } from './windows.ts';
import type { PlayLayer } from './windows.ts';

/** What a track draws this frame, and what a clip that follows the track reads from it. */
interface TrackFrame {
  index: number;
  track: VideoTrack;
  group: VideoGroup | null;
  presence: Presence | null;
  /** The layers, in order; element layers are added once every track's presence is known. */
  layers: Layer[];
  /** The play layers (before and from the cut on) when the track shows a play. */
  plays: { before: PlayLayer; after: PlayLayer; cut: number } | null;
  /** The card the track shows, when it shows one. */
  card: {
    scene: Extract<VideoClip, { kind: 'scene' }>['scene'];
    sceneTime: number;
    sceneDuration: number;
  } | null;
}

type ElementData = Extract<Layer, { kind: 'element' }>['data'];

export function buildFramePlan(
  input: Readonly<PlanInput>,
  time: number,
  frameTime: number,
): FramePlan {
  const { timeline, facts, frameMs } = input;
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
  const place = (state: TrackFrame, clip: Readonly<VideoClip>): Placement =>
    placementOf(clip, rate, time, frameOf(state.group), () => {
      const group = state.group!;
      let pivot = pivots.get(group.id);
      if (pivot === undefined) {
        pivot = groupPivot(timeline, group.id, time, input.resolvedRects, frameMs);
        pivots.set(group.id, pivot);
      }
      return [pivot[0], pivot[1]];
    });

  // Which tracks draw, and what each shows: the joins are worked out once per track.
  const states: (TrackFrame | null)[] = timeline.video.map((track, index) => {
    const group = track.group === null ? null : (groups.get(track.group) ?? null);
    if (track.disabled || group?.disabled === true) return null;
    if (input.preview && (track.hidden || group?.hidden === true)) return null;
    const joins = trackJoins(track, rate, frameMs);
    const presence = presenceAt(track, joins, rate, frameTime);
    return { index, track, group, presence, layers: [], plays: null, card: null };
  });

  // The layers that do not read another track: plays, covers, failure effects, cards.
  for (const state of states) {
    if (state === null || state.presence === null) continue;
    const { presence } = state;
    if (presence.kind === 'window') {
      const drawn = windowLayers({
        join: presence.join,
        left: presence.left,
        right: presence.right,
        track: state.index,
        clockRate: rate,
        play,
        time,
        placementOf: (clip) => place(state, clip),
      });
      state.layers.push(...drawn.layers);
      state.plays = { before: drawn.before, after: drawn.after, cut: presence.join.cut };
      continue;
    }
    const { clip } = presence;
    switch (clip.kind) {
      case 'gameplay': {
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session: clip.id,
          track: state.index,
          time: playTime(clip, time, rate, play),
          placement: place(state, clip),
          mix: 1,
          ghost: null,
        };
        state.layers.push(layer);
        state.plays = { before: layer, after: layer, cut: Number.NEGATIVE_INFINITY };
        break;
      }
      case 'scene': {
        const sceneDuration = clip.inPoint + clip.duration;
        const sceneTime = clamp(clip.inPoint + (time - clip.start), 0, sceneDuration);
        state.card = { scene: clip.scene, sceneTime, sceneDuration };
        state.layers.push({
          kind: 'scene',
          clipId: clip.id,
          track: state.index,
          scene: clip.scene,
          sceneTime,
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
    if (state?.plays != null) primary = state;
  }

  const trackIndex = new Map(timeline.video.map((track, index) => [track.id, index]));
  const pending: { data: Extract<ElementData, { kind: 'live' }>; layer: PlayLayer }[] = [];
  for (const state of states) {
    if (
      state === null ||
      state.presence?.kind !== 'clip' ||
      state.presence.clip.kind !== 'element'
    ) {
      continue;
    }
    const clip = state.presence.clip;
    const info = input.elements.get(clip.elementId);
    if (info === undefined) throw new RangeError(`No layout element ${clip.elementId}`);
    let data: ElementData;
    let card: Extract<Layer, { kind: 'element' }>['card'] = null;
    // What follows a card has no HUD blend to carry the card's fades: they go on its opacity.
    let cardFade = 1;
    if (clip.follows === null) {
      data = followData(primary, { opacity: 1, carry: null }, time, pending);
    } else {
      const followed = states[trackIndex.get(clip.follows) ?? -1];
      if (followed == null || followed.presence === null) continue;
      const fade = followedFade(followed.presence, rate, time);
      if (followed.plays !== null) {
        // The HUD is part of the picture it follows: it fades with it.
        const hud = hudBlendOf(followed.presence, timeline.hudContinuity, time, play);
        if (fade !== 1) hud.opacity *= fade;
        data = followData(followed, hud, time, pending);
      } else if (followed.card !== null) {
        data = { kind: 'result' };
        card = followed.card;
        cardFade = fade;
      } else {
        // A failure effect (the HUD is hidden during it).
        continue;
      }
    }
    const asset = info.asset;
    const fileName = asset === null ? undefined : input.offline.get(asset.sha256);
    const placement = place(state, clip);
    if (cardFade !== 1) placement.opacity *= cardFade;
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
      card,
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

/**
 * The factor the fades of the picture a track shows give what follows it, at `t`: that of its
 * clip, or in a transition's window the two clips' factors blended by how far through the window
 * `t` is, from the left clip's at its start to the right clip's at its end. The picture shows both
 * clips there, and this way the factor is continuous when the window begins and ends and at the
 * cut (a fade of one clip alone must not take what follows to 0 and back).
 */
function followedFade(presence: Readonly<Presence>, clockRate: number, t: number): number {
  if (presence.kind === 'clip') return clipFade(presence.clip, clockRate, t);
  const { join } = presence;
  const u = fraction(t - (join.cut - join.duration / 2), join.duration);
  const left = clipFade(presence.left, clockRate, t);
  const right = clipFade(presence.right, clockRate, t);
  return (1 - u) * left + u * right;
}

/** The data of an element that reads `from`'s play (`result` when there is none); the layer's index is filled in last. */
function followData(
  from: TrackFrame | null,
  hud: HudBlend,
  time: number,
  pending: { data: Extract<ElementData, { kind: 'live' }>; layer: PlayLayer }[],
): ElementData {
  if (from?.plays == null) return { kind: 'result' };
  const data: Extract<ElementData, { kind: 'live' }> = { kind: 'live', play: -1, hud };
  pending.push({ data, layer: time < from.plays.cut ? from.plays.before : from.plays.after });
  return data;
}
