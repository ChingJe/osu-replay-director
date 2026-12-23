import type { SceneKind, SceneLooks } from '../packages/core/src/index.ts';

type Look = SceneLooks[SceneKind][number];

const mapped = (scenes: Readonly<SceneLooks>, change: (look: Look) => Look): SceneLooks =>
  Object.fromEntries(
    Object.entries(scenes).map(([kind, looks]) => [kind, looks.map(change)]),
  ) as unknown as SceneLooks;

/** `scenes` as they are saved from cards that do nothing to the picture under them. */
export const sayingOff = (scenes: Readonly<SceneLooks>): SceneLooks =>
  mapped(scenes, (look) => ({ ...look, behind: { dim: 0, blur: 0 } }));

/** `scenes` without what the cards do to the picture under them, as a look folder has them. */
export const notSaying = (scenes: Readonly<SceneLooks>): SceneLooks =>
  mapped(scenes, ({ behind: _, ...look }) => look);
