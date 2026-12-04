/**
 * The upgrade step of Auto's play. Version 1 kept nothing of how Auto played: the mods and the
 * cursor came from the settings every time the project was opened, so a change of the settings
 * changed every Auto project. Version 2 keeps them in the project (`auto`; null for the project of
 * a replay, which has no Auto play), which is what the settings said when the project is upgraded:
 * the play it showed until then.
 */

import type { AutoPlay } from '../auto/auto-play.ts';

/**
 * The project `stored` (version 1) with `auto` as its `auto`: the play an Auto project has, null
 * for the project of a replay. A project that is not shaped like a project is left as it is.
 */
export function projectWithAuto(
  stored: Readonly<Record<string, unknown>>,
  auto: AutoPlay | null,
): Record<string, unknown> {
  // A copy, so that the project and the settings it came from share nothing (the value is plain data).
  return { ...stored, auto: auto === null ? null : (JSON.parse(JSON.stringify(auto)) as unknown) };
}
