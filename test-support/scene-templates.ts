/**
 * The built-in scene templates by kind and alignment, for tests: the template of the built-in
 * style a scene gets from the settings (the intro cards centred or to the left, the classic results).
 */
import { sceneStyleTemplate } from '../packages/core/src/scenes/scene-styles.ts';
import type { SceneKind, SceneTemplate } from '../packages/core/src/index.ts';

export function builtinSceneTemplate(
  kind: SceneKind,
  options: { align: 'center' | 'left' },
): SceneTemplate {
  const style = kind === 'results' ? 'classic' : options.align === 'left' ? 'left' : 'centred';
  const template = sceneStyleTemplate(`builtin:${kind}.${style}`);
  if (template === null) throw new Error(`No built-in template for ${kind}`);
  return template;
}
