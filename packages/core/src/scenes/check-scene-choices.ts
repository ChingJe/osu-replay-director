/**
 * The check of the scenes a layout preset or a project carries (the look of new cards): for each
 * scene its style, the style's option values and the component theme (`SceneChoice`), or the first wrong field's path
 * (`field-checks.ts`).
 */

import { checkLibraryId } from '../library/check-library-id.ts';
import { checkCardBehind } from './card-behind.ts';
import { checkHiddenMods } from './hidden-mods.ts';
import { fail, list, object, pattern, text } from '../field-checks.ts';
import { SKIN_NAME_LENGTH } from '../skin-name-length.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { checkKnownOptionValues, checkOptionShape } from '../styles/option-schema.ts';
import { STYLE_ID, styleIdType } from '../styles/registry.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { checkComponentTheme } from '../theme/theme.ts';

/** Most looks one kind of card can have saved (a card each). */
const MAX_LOOKS = 256;

/**
 * Throws `Invalid` at the first field of `value` that is not a valid list of looks (at least one) for every kind of card as a
 * layout preset keeps it: a style need only be of the id form and name the scene. The values of
 * the options a style `registry` knows has must be valid; options it does not have (added by
 * another version) are dropped when the layout preset is applied. Without a `registry` only the
 * shape is checked (a project keeps what the user chose, whatever styles this version has).
 * A look may name the skin of its mod icons: by library id in a project, by name (`named`) in a
 * layout preset, the mods it hides (`hiddenMods`) and what a card does to the picture under it
 * (`behind`).
 */
export function checkStoredScenes(
  value: unknown,
  path: string,
  registry?: StyleRegistry,
  named = false,
): void {
  const scenes = object(value, path, SCENE_KINDS);
  for (const kind of SCENE_KINDS) {
    const looks = list(scenes[kind], `${path}.${kind}`, MAX_LOOKS);
    if (looks.length === 0) fail(`${path}.${kind}`, 'at least one look');
    for (const [n, look] of looks.entries()) {
      const at = `${path}.${kind}[${n}]`;
      const scene = object(
        look,
        at,
        ['styleId', 'options', 'theme'],
        [named ? 'skinName' : 'skinId', 'hiddenMods', 'behind'],
      );
      if (scene.skinName !== undefined) text(scene.skinName, `${at}.skinName`, SKIN_NAME_LENGTH, 1);
      if (scene.skinId !== undefined) checkLibraryId(scene.skinId, `${at}.skinId`);
      if (scene.hiddenMods !== undefined) checkHiddenMods(scene.hiddenMods, `${at}.hiddenMods`);
      if (scene.behind !== undefined) checkCardBehind(scene.behind, `${at}.behind`);
      const styleId = pattern(scene.styleId, `${at}.styleId`, STYLE_ID, 'a style id');
      if (styleIdType(styleId) !== kind) fail(`${at}.styleId`, `a style of the ${kind} scene`);
      checkOptionShape(scene.options, `${at}.options`);
      checkComponentTheme(scene.theme, `${at}.theme`);
      checkKnownOptionValues(
        registry?.get(styleId)?.options,
        scene.options as Record<string, unknown>,
        `${at}.options`,
      );
    }
  }
}
