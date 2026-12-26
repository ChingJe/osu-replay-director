/** What a pack's `scene.out` and `scene.fade` come to for the values of its parameters. */

import { parseExpression } from '../expression.ts';
import { SCENE_FADE_MS } from '../validate-scene.ts';
import type { SceneTiming } from '../types.ts';
import { compileExpression } from './compile.ts';
import { FrameScope } from './frame-scope.ts';
import type { Value } from './values.ts';

export interface SceneExit {
  readonly out: number;
  readonly fade: boolean;
}

/**
 * The exit of `scene` with the parameters `params`: an `out` with no value is `fallback`, and one
 * out of range is held to it; only `false` turns the program's own fade off.
 */
export function sceneExitOf(
  scene: Pick<SceneTiming, 'out' | 'fade'>,
  params: ReadonlyMap<string, Value>,
  fallback: number,
): SceneExit {
  const scope = new FrameScope(new Map());
  scope.params = params;
  const read = (source: number | boolean | string | undefined): Value =>
    typeof source === 'string'
      ? compileExpression(parseExpression(source))(scope)
      : (source ?? null);
  const out = read(scene.out);
  return {
    out:
      typeof out === 'number'
        ? Math.min(SCENE_FADE_MS.max, Math.max(SCENE_FADE_MS.min, out))
        : fallback,
    fade: read(scene.fade) !== false,
  };
}
