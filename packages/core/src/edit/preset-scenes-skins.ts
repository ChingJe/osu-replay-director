/**
 * The skin of the mod icons in the saved looks of the cards. A layout preset names the skin (the
 * library of another computer has other ids), so saving turns a look's `skinId` into the
 * `skinName` of that skin, and laying the looks turns the name back into the id of the skin of
 * this library that has it. A name the library has no skin of leaves the look with text badges and
 * is told to the caller, each name once.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';

/** `looks` with each look's `skinId` turned into the `skinName` of that skin; a skin the library has no name for is not saved. */
export function withSceneSkinNames(
  looks: Readonly<SceneLooks>,
  skinNameOf: (skinId: string) => string | null,
): SceneLooks {
  const named = {} as SceneLooks;
  for (const kind of SCENE_KINDS) {
    named[kind] = looks[kind].map((look): SceneChoice => {
      const { skinId, skinName: _name, ...rest } = look;
      const name = skinId === undefined ? null : skinNameOf(skinId);
      return name === null ? rest : { ...rest, skinName: name };
    });
  }
  return named;
}

/** `looks` with each look's `skinName` turned into the `skinId` of that skin, and the names no skin has. */
export function withSceneSkinIds(
  looks: Readonly<SceneLooks>,
  skinIdOf: (name: string) => string | null,
): { looks: SceneLooks; missing: string[] } {
  const missing: string[] = [];
  const laid = {} as SceneLooks;
  for (const kind of SCENE_KINDS) {
    laid[kind] = looks[kind].map((look): SceneChoice => {
      const { skinName, skinId: _id, ...rest } = look;
      if (skinName === undefined) return rest;
      const skinId = skinIdOf(skinName);
      if (skinId !== null) return { ...rest, skinId };
      if (!missing.includes(skinName)) missing.push(skinName);
      return rest;
    });
  }
  return { looks: laid, missing };
}
