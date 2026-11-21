/**
 * The built-in scene template, for tests: the results. The player card and the beatmap card are
 * style packs and have none.
 */
import { resultsTemplate } from '../packages/core/src/scenes/builtin-templates.ts';
import type { SceneTemplate } from '../packages/core/src/index.ts';

export function builtinSceneTemplate(): SceneTemplate {
  return resultsTemplate();
}
