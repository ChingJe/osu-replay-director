/**
 * The built-in scene templates by kind and alignment, for tests: the template of a card the way
 * the settings lay it out (the beatmap card centred or to the left, the classic results). The
 * player card is a style pack and has none.
 */
import { builtinTemplate } from '../packages/core/src/scenes/builtin-templates.ts';
import type { SceneKind, SceneTemplate } from '../packages/core/src/index.ts';

export function builtinSceneTemplate(
  kind: Exclude<SceneKind, 'playerCard'>,
  options: { align: 'center' | 'left' },
): SceneTemplate {
  return builtinTemplate(kind, options.align);
}
