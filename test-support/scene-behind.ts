import type { SceneLooks } from '../packages/core/src/index.ts';

/** `scenes` without what the cards do to the picture under them, as a look folder has them. */
export const notSaying = (scenes: Readonly<SceneLooks>): SceneLooks =>
  Object.fromEntries(
    Object.entries(scenes).map(([kind, looks]) => [
      kind,
      looks.map(({ behind: _, ...look }) => look),
    ]),
  ) as unknown as SceneLooks;
