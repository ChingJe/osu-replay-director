/**
 * The checks of the scenes an export job or a layout preset carries: for each scene its style
 * and the style's option values (`SceneChoice`), or the first wrong field's path
 * (`field-checks.ts`).
 */

import { fail, object, pattern } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import {
  checkKnownOptionValues,
  checkOptionShape,
  checkOptionValues,
} from '../styles/option-schema.ts';
import { STYLE_ID, styleIdType } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';

/**
 * Throws `Invalid` at the first field of `value` that is not a valid scene of every kind
 * (`Record<SceneKind, SceneChoice>`) of a job: each a style of its scene that `registry` (the
 * application's styles and the job's packs) has, with every option of the style valid.
 */
export function checkJobScenes(value: unknown, path: string, registry: StyleRegistry): void {
  const scenes = object(value, path, SCENE_KINDS);
  for (const kind of SCENE_KINDS) {
    const at = `${path}.${kind}`;
    const scene = object(scenes[kind], at, ['styleId', 'options']);
    const styleId = pattern(scene.styleId, `${at}.styleId`, STYLE_ID, 'a style id');
    const style = registry.get(styleId);
    if (style?.type !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
    checkOptionValues(style.options, scene.options, `${at}.options`);
  }
}

/**
 * Throws `Invalid` at the first field of `value` that is not a valid scene of every kind as a
 * layout preset keeps it: a style need only be of the id form and name the scene. The values of
 * the options a style `registry` knows has must be valid; options it does not have (added by
 * another version) are dropped when the layout preset is applied.
 */
export function checkStoredScenes(value: unknown, path: string, registry: StyleRegistry): void {
  const scenes = object(value, path, SCENE_KINDS);
  for (const kind of SCENE_KINDS) {
    const at = `${path}.${kind}`;
    const scene = object(scenes[kind], at, ['styleId', 'options']);
    const styleId = pattern(scene.styleId, `${at}.styleId`, STYLE_ID, 'a style id');
    if (styleIdType(styleId) !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
    checkOptionShape(scene.options, `${at}.options`);
    checkKnownOptionValues(
      registry.get(styleId)?.options,
      scene.options as Record<string, unknown>,
      `${at}.options`,
    );
  }
}
