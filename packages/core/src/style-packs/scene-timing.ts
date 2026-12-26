/**
 * The timing of a scene's pack with its defaults filled in (`sceneTimingOf`), and the clock a
 * scene runs on (`sceneClock`): a clip shorter than the scene's natural length runs the pack's
 * time faster, so that everything the pack does still happens; the card's own entrance and exit,
 * and what `scene.exit` starts, keep their real length.
 *
 * Scene timing comes in four modules: this one resolves a pack's timing and its clock;
 * `style-packs/scene-style-timing.ts` looks the timing up for a style id; in `web`, `scenes/drawn-timing.ts`
 * applies it to the style a scene is drawn in now, and `scenes/scene-timing.ts` is the card's own
 * entrance and exit motion.
 */

import { DIRECTOR_THEME } from '../theme/theme.ts';
import { paramValues } from './run/param-values.ts';
import { sceneExitOf } from './run/scene-exit.ts';
import type { Value } from './run/values.ts';
import type { SceneTiming, StyleNode, StylePackManifest } from './types.ts';

/**
 * The card's own entrance and exit (those of the card scenes: one source), and the background
 * clip under it, when a pack says nothing.
 */
export const SCENE_DEFAULTS = Object.freeze({
  in: 500,
  out: 400,
  background: Object.freeze({ blur: 28, dim: 0.7, colour: '#0c1220' }),
});

/** A scene's timing with every default filled in. */
export interface ResolvedSceneTiming {
  readonly natural: number;
  readonly settle: number;
  readonly in: number;
  readonly out: number;
  readonly fade: boolean;
  readonly background: { readonly blur: number; readonly dim: number; readonly colour: string };
}

/** The nodes under `nodes`, themselves included: groups hold `children`, a repeat its `item`. */
function* walk(nodes: readonly StyleNode[]): Generator<StyleNode> {
  for (const node of nodes) {
    yield node;
    if (Array.isArray(node.children)) yield* walk(node.children as StyleNode[]);
    if (typeof node.item === 'object' && node.item !== null) yield* walk([node.item as StyleNode]);
  }
}

/**
 * When the entrance of a pack is done: the latest end of an animation that the scene starting
 * triggers (`delay` + `duration` × `iterations`). An animation whose delay or duration is an
 * expression, or that never ends, adds nothing: such a pack says its own `settle`.
 */
export function enterEnd(manifest: Pick<StylePackManifest, 'root'>): number {
  let end = 0;
  for (const node of walk(manifest.root)) {
    if (!Array.isArray(node.animations)) continue;
    for (const animation of node.animations as Record<string, unknown>[]) {
      if (animation.on !== 'scene.enter') continue;
      const { duration, delay = 0, iterations = 1 } = animation;
      if (typeof duration !== 'number' || typeof delay !== 'number') continue;
      if (typeof iterations !== 'number') continue;
      end = Math.max(end, delay + duration * iterations);
    }
  }
  return end;
}

/**
 * The timing of a scene's pack: what it says, else the defaults (`settle`: from the animations).
 * `out` and `fade` may read the parameters: `params` are the card's (`paramValues`), and the
 * pack's defaults when left out.
 */
export function sceneTimingOf(
  manifest: Pick<StylePackManifest, 'root' | 'params' | 'assets'> & { readonly scene: SceneTiming },
  params?: ReadonlyMap<string, Value>,
): ResolvedSceneTiming {
  const { scene } = manifest;
  return {
    natural: scene.natural,
    settle: scene.settle ?? Math.min(scene.natural, enterEnd(manifest)),
    in: scene.in ?? SCENE_DEFAULTS.in,
    ...sceneExitOf(
      scene,
      params ?? paramValues(manifest as StylePackManifest, {}, DIRECTOR_THEME),
      SCENE_DEFAULTS.out,
    ),
    background: { ...SCENE_DEFAULTS.background, ...scene.background },
  };
}

/** What a scene's clock says at one moment of its clip. */
export interface SceneClock {
  /** How much faster the pack's time runs than the clip's: 1, or natural ÷ length for a short clip. */
  readonly rate: number;
  /** The pack's time at the moment (`scene.time`), ms. */
  readonly time: number;
  /** The pack's length of the clip (`scene.length`), ms. */
  readonly length: number;
  /** The pack's time `scene.exit` happens at: `out` before the end of the clip, never before the start. */
  readonly exitAt: number;
}

/**
 * The clock of a scene whose natural length is `natural` and whose card fades out over `out`, at
 * `time` ms into a clip `length` ms long. A clip as long as the natural length or longer, or
 * one with no length, runs at the rate of 1.
 */
export function sceneClock(
  timing: Pick<ResolvedSceneTiming, 'natural' | 'out'>,
  time: number,
  length: number,
): SceneClock {
  const compressed = length > 0 && length < timing.natural;
  // The same operand order as the old scene renderer's `(time * ideal) / length`, so that a
  // pack's time is bit for bit the time the old scenes ran on; the clip's length in pack time
  // is exactly the natural length, so `time >= length` holds at the last frame.
  return {
    rate: compressed ? timing.natural / length : 1,
    time: compressed ? (time * timing.natural) / length : time,
    length: compressed ? timing.natural : length,
    exitAt: Math.max(
      0,
      compressed ? ((length - timing.out) * timing.natural) / length : length - timing.out,
    ),
  };
}

/**
 * The length a clip's scene is timed by, ms. A card that leaves by itself and goes on in a later
 * piece (`whole`, the card's length) plays on as the whole card did, and leaves once, at the end of
 * the later piece. The program's fade is at the end of each piece, as videos made with it have it.
 */
export function timedLength(
  timing: Pick<ResolvedSceneTiming, 'fade'>,
  length: number,
  whole: number | undefined,
): number {
  return timing.fade ? length : (whole ?? length);
}
