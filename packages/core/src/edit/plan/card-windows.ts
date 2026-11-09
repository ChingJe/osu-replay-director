/**
 * The layers of a track inside the window of a join with a card (a card and a play, a failure
 * effect and the card after it, or two cards): what each side draws, from the window's progress.
 *
 * The card is drawn over the other side, which stays in place under it: a crossfade fades the
 * card out (or in) over it, and the background of the card settles into the play's look (`settle`);
 * a fade shows one side at a time through black. A play that the window shows outside its own
 * range either holds one frame (the window on the card's side, or past the play's extent) or
 * borrows the frames next to its range, as a crossfade between two plays does.
 *
 * Words: the model and the IPC call the intro, outro, results and fail clips scenes; this planner
 * calls the same clips cards.
 */

import type { GameplayClip, SceneClip, VideoClip } from '../edit-timeline.ts';
import type { CardTime, Layer, Placement } from '../frame-plan.ts';
import type { PlayExtent } from '../play-facts.ts';
import { playEnd } from '../play-facts.ts';
import type { Join } from '../transition.ts';
import { cardMix } from './card-mix.ts';
import { copyPlacement } from './placement.ts';
import { clampMaxWins, fraction } from './window-math.ts';
import { playTime } from './windows.ts';
import type { PlayLayer } from './windows.ts';

/** What one side of the window contributes to the elements that follow the track. */
export interface CardSide {
  /** Whether the side's picture is drawn this frame. */
  drawn: boolean;
  /** The factor on the opacity of what follows the side (`CardMix`). */
  factor: number;
  /** The play layer, when the side is a gameplay clip that is drawn. */
  play: PlayLayer | null;
  /** The card, when the side is a card that is drawn. */
  card: CardTime | null;
}

export interface CardWindowInput {
  join: Join;
  left: Readonly<VideoClip>;
  right: Readonly<VideoClip>;
  track: number;
  clockRate: number;
  /** The project's frame length, ms: a held last frame is one frame before the clip's end. */
  frameMs: number;
  play: Readonly<PlayExtent>;
  /** The video time of the layer (a subframe's). */
  time: number;
  /** A clip's placement at `time`. */
  placementOf: (clip: Readonly<VideoClip>) => Placement;
  /** Which of a card's own entrance and exit play (see `CardTime.edges`). */
  edgesOf: (clip: Readonly<SceneClip>) => CardTime['edges'];
}

export interface CardWindowLayers {
  layers: Layer[];
  left: CardSide;
  right: CardSide;
}

type SceneLayer = Extract<Layer, { kind: 'scene' }>;

/** The card's time at video time `t`, held within its own time `[inPoint, inPoint + duration]`. */
export function cardTimeAt(
  clip: Readonly<SceneClip>,
  t: number,
  edges: CardTime['edges'],
): CardTime {
  const sceneDuration = clip.inPoint + clip.duration;
  const sceneTime = clampMaxWins(clip.inPoint + (t - clip.start), clip.inPoint, sceneDuration);
  return { scene: clip.scene, sceneTime, sceneDuration, edges };
}

/**
 * The beatmap time a gameplay clip shows in a window at a join with a card. On the card's side
 * it holds its first frame (the clip is on the right) or its last (on the left); in a centred
 * window it plays on into its handle, held at the play's edges.
 */
function playTimeIn(
  clip: Readonly<GameplayClip>,
  position: 'left' | 'right',
  input: CardWindowInput,
): number {
  const { join, clockRate, frameMs, play, time } = input;
  if (join.align === 'center') return playTime(clip, time, clockRate, play);
  const held =
    position === 'right'
      ? clip.inPoint
      : Math.max(clip.inPoint, clip.outPoint - frameMs * clockRate);
  return clampMaxWins(held, play.start, playEnd(play));
}

export function cardWindowLayers(input: CardWindowInput): CardWindowLayers {
  const { join, left, right, track, time } = input;
  const mix = cardMix(join, time);
  const cardAt = join.join.kind === 'card' ? join.join.card : 'both';
  const sides = {
    left: { drawn: mix.leftDrawn, factor: mix.left, play: null, card: null } as CardSide,
    right: { drawn: mix.rightDrawn, factor: mix.right, play: null, card: null } as CardSide,
  };
  // The card is on top; between two cards the right one is.
  const topPosition = cardAt === 'left' ? 'left' : 'right';
  const underPosition = topPosition === 'left' ? 'right' : 'left';
  /** The layer of one side; `top` marks the card drawn over the other side. */
  const layerOf = (position: 'left' | 'right', top: boolean): Layer => {
    const clip = position === 'left' ? left : right;
    const side = sides[position];
    const placement = input.placementOf(clip);
    switch (clip.kind) {
      case 'gameplay': {
        const layer: PlayLayer = {
          kind: 'play',
          clipId: clip.id,
          session: clip.id,
          track,
          time: playTimeIn(clip, position, input),
          placement,
          mix: 1,
          ghost: null,
        };
        side.play = layer;
        return layer;
      }
      case 'fail':
        return {
          kind: 'fail',
          clipId: clip.id,
          track,
          style: clip.style,
          progress: fraction(time - clip.start, clip.duration),
          placement,
        };
      case 'scene': {
        const card = cardTimeAt(clip, time, input.edgesOf(clip));
        side.card = card;
        // Only a card over a play settles its background into the play's: a failure effect or
        // another card under it has no play background to settle into.
        const under = underPosition === 'left' ? left : right;
        const overPlay = top && under.kind === 'gameplay' && join.kind === 'crossfade';
        const layer: SceneLayer = {
          kind: 'scene',
          clipId: clip.id,
          track,
          scene: card.scene,
          sceneTime: card.sceneTime,
          sceneDuration: card.sceneDuration,
          placement,
          mix: top && join.kind === 'crossfade' ? side.factor : 1,
          settle: overPlay ? 1 - side.factor : null,
          edges: card.edges,
        };
        return layer;
      }
      case 'element':
        throw new RangeError('An element clip makes no join');
    }
  };

  if (join.kind === 'fade') {
    // One side at a time, the black over it.
    const position = mix.leftDrawn ? 'left' : 'right';
    const layer = layerOf(position, false);
    const cover: Layer = {
      kind: 'cover',
      track,
      placement: copyPlacement(layer.placement),
      cover: { kind: 'black', opacity: mix.black },
    };
    return { layers: [layer, cover], left: sides.left, right: sides.right };
  }
  const under = layerOf(underPosition, false);
  const top = layerOf(topPosition, true);
  return { layers: [under, top], left: sides.left, right: sides.right };
}
