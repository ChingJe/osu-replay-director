/** What a card of two plays reads of each of them: `left.` or `right.` before a value of a card. */

import { VALUES } from './catalogue-values.ts';
import {
  SCENE_FIELD_TYPES,
  SCENE_GENERAL_VALUES,
  SCENE_TEXT_INFO,
  SCENE_VALUE_INFO,
  sceneName,
} from './scene-names.ts';
import type { SceneNameInfo } from './scene-names.ts';
import { sidedName } from './sided-names.ts';
import { FORMAT_VERSION_6 } from './types.ts';

/** The values of a comparison that a card of two plays has too; it reads when a play failed as `play.failedAt`. */
export const COMPARED_VALUES = ['pp', 'score'] as const;

/** Each client counts its own score, which `left.score` makes comparable. */
const NOT_COMPARABLE: readonly string[] = ['play.score', 'play.score.text'];

/** The values of a card a side has, in order; the beatmap is one, and the boards are of one play. */
export const SIDED_SCENE_NAMES: readonly string[] = [
  ...Object.keys(SCENE_VALUE_INFO),
  ...Object.keys(SCENE_FIELD_TYPES),
  ...Object.keys(SCENE_TEXT_INFO),
  ...SCENE_GENERAL_VALUES,
]
  .filter((name) => /^(?:player|play)\./u.test(name) && !NOT_COMPARABLE.includes(name))
  .filter((name, index, all) => all.indexOf(name) === index)
  .sort();

const SIDED: ReadonlySet<string> = new Set(SIDED_SCENE_NAMES);

/** What a card of two plays reads by `name`; undefined for a name that is of no side. */
export function sidedSceneName(
  name: string,
): Pick<SceneNameInfo, 'type' | 'need' | 'since'> | undefined {
  const sided = sidedName(name);
  if (sided === null) return undefined;
  const own = (COMPARED_VALUES as readonly string[]).includes(sided.name)
    ? VALUES[name]
    : SIDED.has(sided.name)
      ? (sceneName(sided.name) ?? VALUES[sided.name])
      : undefined;
  if (own === undefined) return undefined;
  const { type, need } = own;
  return { type, ...(need === undefined ? {} : { need }), since: FORMAT_VERSION_6 };
}
