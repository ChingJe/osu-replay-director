/**
 * Checks what only the pack of a scene has: its `scene` timing and a box that is the whole
 * reference frame of its orientation. A pack of any other kind may not have a `scene`.
 */

import { isPlainObject } from '../field-checks.ts';
import { BACKGROUND_LIMITS } from '../styles/background-limits.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import { isSceneType } from './catalogue.ts';
import type { PackContext } from './pack-context.ts';
import { checkValue } from './properties.ts';
import { FORMAT_VERSION_6 } from './types.ts';

/** The range of the natural length of a scene (ms). */
const SCENE_NATURAL_MS = Object.freeze({ min: 1000, max: 10_000 });
/** The range of the card's own entrance and exit (ms). */
export const SCENE_FADE_MS = Object.freeze({ min: 0, max: 2000 });

const SCENE_KEYS = ['natural', 'settle', 'in', 'out', 'fade', 'background'];
const BACKGROUND_KEYS = ['blur', 'dim', 'colour'];

function checkNumber(
  context: PackContext,
  path: string,
  value: unknown,
  min: number,
  max: number,
): boolean {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    context.report(path, `must be a number from ${min} to ${max}`);
    return false;
  }
  return true;
}

function checkBackground(context: PackContext, background: unknown): void {
  if (!isPlainObject(background)) {
    context.report('scene.background', 'must be { blur, dim, colour }');
    return;
  }
  for (const key of Object.keys(background)) {
    if (!BACKGROUND_KEYS.includes(key)) {
      context.report(`scene.background.${key}`, 'is not a property of the background');
    }
  }
  const { blur, dim, colour } = background;
  if (blur !== undefined) {
    checkNumber(
      context,
      'scene.background.blur',
      blur,
      BACKGROUND_LIMITS.blur.min,
      BACKGROUND_LIMITS.blur.max,
    );
  }
  if (dim !== undefined) {
    checkNumber(
      context,
      'scene.background.dim',
      dim,
      BACKGROUND_LIMITS.dim.min,
      BACKGROUND_LIMITS.dim.max,
    );
  }
  if (colour !== undefined && !(typeof colour === 'string' && /^#[0-9a-f]{6}$/i.test(colour))) {
    context.report('scene.background.colour', 'must be a colour #rrggbb');
  }
}

/** Checks `scene` of a scene's pack (required), and that other packs have none. */
export function checkScene(context: PackContext, json: Record<string, unknown>): void {
  const { scene } = json;
  if (!isSceneType(context.elementType)) {
    if (scene !== undefined) context.report('scene', 'is only for the pack of a scene');
    return;
  }
  const { box, place } = json;
  const frame = REFERENCE_FRAMES[json.orientation === 'vertical' ? 'vertical' : 'horizontal'];
  if (
    isPlainObject(box) &&
    (box.width !== frame.width ||
      box.height !== frame.height ||
      (box.resize !== undefined && box.resize !== 'scale'))
  ) {
    context.report(
      'box',
      `must be ${frame.width} × ${frame.height} and scale, the whole frame at the reference size`,
    );
  }
  if (isPlainObject(place) && (place.x !== 0 || place.y !== 0)) {
    context.report('place', 'must be { x: 0, y: 0 } for a scene');
  }
  if (!isPlainObject(scene)) {
    context.report('scene', 'must be { natural }: how long the scene is, at its natural length');
    return;
  }
  for (const key of Object.keys(scene)) {
    if (!SCENE_KEYS.includes(key)) context.report(`scene.${key}`, 'is not a property of scene');
  }
  const natural = scene.natural;
  const naturalOk = checkNumber(
    context,
    'scene.natural',
    natural,
    SCENE_NATURAL_MS.min,
    SCENE_NATURAL_MS.max,
  );
  if (scene.settle !== undefined) {
    checkNumber(context, 'scene.settle', scene.settle, 0, naturalOk ? (natural as number) : 0);
  }
  for (const key of ['in', 'out'] as const) {
    // An `out` that is an expression reads the parameters, which are not registered yet.
    if (scene[key] !== undefined && !(key === 'out' && typeof scene[key] === 'string')) {
      checkNumber(context, `scene.${key}`, scene[key], SCENE_FADE_MS.min, SCENE_FADE_MS.max);
    }
  }
  if (scene.background !== undefined) checkBackground(context, scene.background);
}

/** Checks what of `scene` may read the parameters, once they are registered. */
export function checkSceneExit(context: PackContext, json: Record<string, unknown>): void {
  const { scene } = json;
  if (!isSceneType(context.elementType) || !isPlainObject(scene)) return;
  const scope = context.scope({ paramsOnly: true });
  if (typeof scene.out === 'string' && context.has('scene.out', FORMAT_VERSION_6)) {
    checkValue(context, 'scene.out', scene.out, 'number', scope);
  }
  if (Object.hasOwn(scene, 'fade') && context.has('scene.fade', FORMAT_VERSION_6)) {
    checkValue(context, 'scene.fade', scene.fade, 'boolean', scope);
  }
}
