/**
 * The website's data a project keeps (`StudioProject.website`), in the terms of the questions
 * `PlayWebsite` asks.
 */

import type { KeptWebsite } from '@ord/core';

/** Whether `after` holds everything `before` does, each as it was. */
export function isGrownFrom(
  before: KeptWebsite | undefined,
  after: KeptWebsite | undefined,
): boolean {
  if (before === after) return true;
  if (before === undefined || after === undefined) return false;
  const same = <T>(was: T | undefined, is: T | undefined) => was === undefined || was === is;
  const all = <T>(was: readonly T[], is: readonly T[]) => {
    const there = new Set(is);
    return was.every((item) => there.has(item));
  };
  return (
    same(before.beatmap, after.beatmap) &&
    same(before.player, after.player) &&
    same(before.topPlays, after.topPlays) &&
    all(before.boards, after.boards) &&
    all(before.avatars, after.avatars) &&
    all(before.pictures, after.pictures)
  );
}
