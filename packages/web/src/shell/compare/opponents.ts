import { clockRate, parseLibraryId } from '@ord/core';
import type { BeatmapSetInfo, ReplayInfo } from '@ord/core';
import { bestFirst, buildIndex } from '../../library/library-index.ts';
import type { IndexedReplay } from '../../library/library-index.ts';

export interface LibraryLists {
  readonly sets: readonly BeatmapSetInfo[];
  readonly replays: readonly ReplayInfo[];
}

/** A replay of the difficulty of another, as the second play of a video with it. */
export interface Opponent {
  readonly replay: IndexedReplay;
  /** Why the two cannot be in one video, for the user; null when they can. */
  readonly why: string | null;
}

/** `1.0×`, `1.25×`. */
export function speedText(rate: number): string {
  return `${rate.toFixed(2).replace(/0$/, '')}×`;
}

export const hashOf = (id: string): string | undefined => parseLibraryId(id)?.id;

/** The difficulties called as the ones with `md5` are, by artist, title, mapper and name. */
function versionsOfDifficulty(sets: readonly BeatmapSetInfo[], md5: string): Set<string> {
  const names = new Map<string, Set<string>>();
  let own: Set<string> | undefined;
  for (const set of sets) {
    for (const difficulty of set.difficulties) {
      const { artist, title, creator, version } = difficulty;
      const name = [artist, title, creator, version].join('\n');
      const versions = names.get(name) ?? new Set();
      names.set(name, versions.add(difficulty.md5));
      if (difficulty.md5 === md5) own = versions;
    }
  }
  return own ?? new Set([md5]);
}

/** The replays of the difficulty `first` is of: those that can be compared with it, then the others, each best first. */
export function opponentsOf(first: ReplayInfo, { sets, replays }: LibraryLists): Opponent[] {
  if (first.beatmapMd5 === null) return [];
  const versions = versionsOfDifficulty(sets, first.beatmapMd5);
  const { difficulties } = buildIndex(
    sets.filter((set) => set.difficulties.some(({ md5 }) => versions.has(md5))),
    replays.filter(({ beatmapMd5 }) => beatmapMd5 !== null && versions.has(beatmapMd5)),
  );
  const rate = clockRate(first.mods);
  const whyNot = ({ info }: IndexedReplay): string | null => {
    if (hashOf(info.id) === hashOf(first.id)) return 'This replay';
    if (info.beatmapMd5 !== first.beatmapMd5) return 'Another version of the beatmap';
    const own = clockRate(info.mods);
    return own === rate ? null : `${speedText(own)} · this play is ${speedText(rate)}`;
  };
  const all = [...difficulties.values()]
    .filter(({ info }) => versions.has(info.md5))
    .flatMap((difficulty) => difficulty.replays)
    .sort(bestFirst)
    .map((replay) => ({ replay, why: whyNot(replay) }));
  return [...all.filter(({ why }) => why === null), ...all.filter(({ why }) => why !== null)];
}
