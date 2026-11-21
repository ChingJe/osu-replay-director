/**
 * The built-in scene templates by kind and alignment, for tests: the template of a card the way
 * the settings lay it out (the intro cards centred or to the left, the classic results).
 */
import { builtinTemplate } from '../packages/core/src/scenes/builtin-templates.ts';
import type { SceneKind, SceneTemplate } from '../packages/core/src/index.ts';

export function builtinSceneTemplate(
  kind: SceneKind,
  options: { align: 'center' | 'left' },
): SceneTemplate {
  return builtinTemplate(kind, options.align);
}
