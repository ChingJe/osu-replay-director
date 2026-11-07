/**
 * The frame plan: for each video track the clip (or the two clips of a transition's window) it
 * shows, drawn as layers in the tracks' draw order. Pure and deterministic; the caller gives every
 * fact the plan needs (`PlanInput`) and composites what comes back.
 */

import { clipEnd, MEDIA_ELEMENT_TYPES, timelineEnd } from '../clips.ts';
import type {
  ElementClip,
  SceneClip,
  VideoClip,
  VideoGroup,
  VideoTrack,
} from '../edit-timeline.ts';
import type { CardTime, FramePlan, Layer, Placement, PlanInput } from '../frame-plan.ts';
import { drawOrder, groupPivot } from '../groups.ts';
import type { HudBlend } from '../play-facts.ts';
import { trackJoins } from '../transition.ts';
import type { Join } from '../transition.ts';
import { cardTimeAt, cardWindowLayers } from './card-windows.ts';
import type { CardSide } from './card-windows.ts';
import { clipFade, fadeToBlack } from './fade.ts';
import { hudBlendOf } from './hud.ts';
import { groupFrameAt, placementOf } from './placement.ts';
import type { GroupFrame } from './placement.ts';
import { presenceAt } from './presence.ts';
import type { Presence } from './presence.ts';
import { fraction } from './window-math.ts';
import { playTime, windowLayers } from './windows.ts';
import type { PlayLayer } from './windows.ts';

/** What a track shows in the window of a join with a card, for the clips that follow the track. */
interface CardWindowFrame {
  join: Join;
  left: CardSide;
  right: CardSide;
}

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
  card: CardTime | null;
  /** In the window of a join with a card: what each side contributes. Null elsewhere. */
  window: CardWindowFrame | null;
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
  /** The placement of `clip` at `at` (the frame's time unless a clip is held at one of its ends). */
  const place = (state: TrackFrame, clip: Readonly<VideoClip>, at: number = time): Placement =>
    placementOf(clip, rate, at, frameOf(state.group), () => {
      const group = state.group!;
      let pivot = pivots.get(group.id);
      if (pivot === undefined) {
        pivot = groupPivot(timeline, group.id, time, input.resolvedRects, frameMs);
        pivots.set(group.id, pivot);
      }
      return [pivot[0], pivot[1]];
    });

  // Which tracks draw, and what each shows: the joins are worked out once per track.
  const trackJoinsOf = new Map<VideoTrack, ReadonlyMap<string, Join>>();
  const states: (TrackFrame | null)[] = timeline.video.map((track, index) => {
    const group = track.group === null ? null : (groups.get(track.group) ?? null);
    if (track.disabled || group?.disabled === true) return null;
    if (input.preview && (track.hidden || group?.hidden === true)) return null;
    const joins = trackJoins(track, rate, frameMs);
    trackJoinsOf.set(track, joins);
    const presence = presenceAt(track, joins, rate, frameTime);
    return { index, track, group, presence, layers: [], plays: null, card: null, window: null };
  });

  /** Which of a card's own entrance and exit play: the side of a join that plays a transition does not. */
  const edgesOf = (track: VideoTrack, clip: Readonly<SceneClip>): CardTime['edges'] => {
    const joins = trackJoinsOf.get(track)!;
    const next = track.clips[track.clips.indexOf(clip) + 1];
    const into = joins.get(clip.id);
    const out = next === undefined ? undefined : joins.get(next.id);
    return {
      entrance: into === undefined || into.kind === 'cut',
      exit: out === undefined || out.kind === 'cut',
    };
  };

  // The layers that do not read another track: plays, covers, failure effects, cards.
  for (const state of states) {
    if (state === null || state.presence === null) continue;
    const { presence } = state;
    if (presence.kind === 'window' && presence.join.join.kind === 'card') {
      const drawn = cardWindowLayers({
        join: presence.join,
        left: presence.left,
        right: presence.right,
        track: state.index,
        clockRate: rate,
        frameMs,
        play,
        time,
        placementOf: (clip) => place(state, clip),
        edgesOf: (clip) => edgesOf(state.track, clip),
      });
      state.layers.push(...drawn.layers);
      state.window = { join: presence.join, left: drawn.left, right: drawn.right };
      // What reads "the play of the track" reads the one drawn, held or not.
      const shown = drawn.left.play ?? drawn.right.play;
      if (shown !== null) state.plays = { before: shown, after: shown, cut: presence.join.cut };
      continue;
    }
    if (presence.kind === 'window') {
      const drawn = windowLayers({
        join: presence.join,
        left: presence.left as Extract<VideoClip, { kind: 'gameplay' }>,
        right: presence.right as Extract<VideoClip, { kind: 'gameplay' }>,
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
        const card = cardTimeAt(clip, time, edgesOf(state.track, clip));
        state.card = card;
        state.layers.push({
          kind: 'scene',
          clipId: clip.id,
          track: state.index,
          scene: clip.scene,
          sceneTime: card.sceneTime,
          sceneDuration: card.sceneDuration,
          placement: place(state, clip),
          mix: 1,
          settle: null,
          edges: card.edges,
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
    if (state === null) continue;
    // What the clip shows: the clip on its track, else (for the HUD of a play that a card
    // transition shows before it starts or after it ends) the clip held at its first or last frame.
    const shown = elementShown(state, states, trackIndex, frameMs, rate, time);
    if (shown === null) continue;
    const { clip, at, side } = shown;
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
      const fade = followedFade(followed.presence, rate, time, side ?? sideAt(followed, time));
      if (followed.window !== null) {
        // The window of a join with a card: the side that the clip belongs to.
        const from = followed.window[side ?? sideAt(followed, time)];
        if (!from.drawn || !(from.factor > 0)) continue;
        if (from.play !== null) {
          const hud = hudBlendOf(followed.presence, timeline.hudContinuity, time, play);
          if (fade !== 1) hud.opacity *= fade;
          data = followData({ ...followed, plays: samePlay(from.play) }, hud, time, pending);
        } else if (from.card !== null) {
          data = { kind: 'result' };
          card = from.card;
          cardFade = from.factor * fade;
        } else {
          // A failure effect (the HUD is hidden during it).
          continue;
        }
      } else if (followed.plays !== null) {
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
    const placement = place(state, clip, at);
    if (cardFade !== 1) placement.opacity *= cardFade;
    state.layers.push({
      kind: 'element',
      clipId: clip.id,
      track: state.index,
      elementId: clip.elementId,
      placement,
      clock: MEDIA_ELEMENT_TYPES.includes(info.type)
        ? clip.media.inPoint + (at - clip.start)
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

/** A play layer as what a track shows on both sides of its cut (the window of a card join draws one). */
function samePlay(layer: PlayLayer): TrackFrame['plays'] {
  return { before: layer, after: layer, cut: Number.NEGATIVE_INFINITY };
}

/** Which side of a join a clip at `time` belongs to: the left clip's before the cut, the right one's from it on. */
function sideAt(followed: Readonly<TrackFrame>, time: number): 'left' | 'right' {
  return followed.window !== null && time < followed.window.join.cut ? 'left' : 'right';
}

/**
 * The element clip a track draws this frame and the video time its picture is at (`at`): the
 * clip on the track at `time`, drawn at `time`. When the track has no clip now, the window of a
 * join with a card that the clip follows can still show it: a clip that starts where the cut is
 * (the HUD of a play that starts where the card ends, the elements of the card that follows a
 * play) is drawn held at its first moment while the window runs up to the cut, and one that ends
 * at the cut held at its last moment while the window runs on after it, so that the picture it
 * belongs to shows its elements throughout. Then `side` is the side of the join the clip belongs
 * to; otherwise it is null, the side being the one `time` is on.
 */
function elementShown(
  state: Readonly<TrackFrame>,
  states: readonly (TrackFrame | null)[],
  trackIndex: ReadonlyMap<string, number>,
  frameMs: number,
  clockRate: number,
  time: number,
): { clip: ElementClip; at: number; side: 'left' | 'right' | null } | null {
  if (state.presence?.kind === 'clip' && state.presence.clip.kind === 'element') {
    return { clip: state.presence.clip, at: time, side: null };
  }
  if (state.presence !== null) return null;
  for (const clip of state.track.clips) {
    if (clip.kind !== 'element' || clip.disabled || clip.follows === null) continue;
    const window = states[trackIndex.get(clip.follows) ?? -1]?.window;
    if (window == null) continue;
    const { cut } = window.join;
    const tolerance = frameMs / 2;
    if (Math.abs(clip.start - cut) <= tolerance && time < clip.start) {
      return { clip, at: clip.start, side: 'right' };
    }
    const end = clipEnd(clip, clockRate);
    if (Math.abs(end - cut) <= tolerance && time >= end) {
      return { clip, at: Math.max(clip.start, end - frameMs), side: 'left' };
    }
  }
  return null;
}

/**
 * The factor the fades of the picture a track shows give what follows it, at `t`: that of its
 * clip, or in a transition's window the two clips' factors blended by how far through the window
 * `t` is, from the left clip's at its start to the right clip's at its end. The picture shows both
 * clips there, and this way the factor is continuous when the window begins and ends and at the
 * cut (a fade of one clip alone must not take what follows to 0 and back). In the window of a
 * join with a card the two sides' factors are not blended: what follows a side takes that side's
 * (`side`; the card's mix is given apart).
 */
function followedFade(
  presence: Readonly<Presence>,
  clockRate: number,
  t: number,
  side: 'left' | 'right',
): number {
  if (presence.kind === 'clip') return clipFade(presence.clip, clockRate, t);
  const { join } = presence;
  if (join.join.kind === 'card') {
    return clipFade(side === 'left' ? presence.left : presence.right, clockRate, t);
  }
  const u = fraction(t - join.start, join.duration);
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
