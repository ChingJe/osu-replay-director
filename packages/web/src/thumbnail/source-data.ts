/**
 * Whose data a thumbnail shows: the project's own play (its scene data, made as the scenes'),
 * another replay of the library (the stats the library lists for it, with no run of the play),
 * or a beatmap of the library alone (the play's tokens are then empty until typed in).
 */

import { beatmapFacts, gradeLetter, replayFacts } from '@ord/core';
import type { BeatmapIds, ThumbnailFacts, ThumbnailSource } from '@ord/core';
import { call } from '../ipc.ts';
import { buildIndex, difficultyKey } from '../library/library-index.ts';
import type { IndexedDifficulty, IndexedReplay, LibraryIndex } from '../library/library-index.ts';
import { beatmapSetFileUrl } from '../library/files.ts';

/** A source's data, and the pictures it shows. */
export interface SourceData {
  readonly facts: ThumbnailFacts;
  /** The beatmap's background (`ord://`); null without one. */
  readonly backgroundUrl: string | null;
  /** The player's avatar; null draws their initials. */
  readonly avatarUrl: string | null;
  /** What the source is, in words ("Sample Player — Song [Insane]"). */
  readonly label: string;
}

/** Reads the library's beatmaps and replays, as the library screen indexes them. */
export async function readLibrary(): Promise<LibraryIndex> {
  const [sets, replays] = await Promise.all([
    call('library.listBeatmapSets', {}),
    call('library.listReplays', {}),
  ]);
  return buildIndex(sets, replays);
}

/** "Song [Insane]" of a difficulty. */
export function difficultyLabel(difficulty: IndexedDifficulty): string {
  return `${difficulty.info.artist} - ${difficulty.info.title} [${difficulty.info.version}]`;
}

/** "Player — Artist - Song [Insane]" of a replay. */
export function replayLabel(replay: IndexedReplay): string {
  const map =
    replay.difficulty === null
      ? 'a beatmap not in the library'
      : difficultyLabel(replay.difficulty);
  return `${replay.player ?? 'Unknown player'} — ${map}`;
}

function backgroundOf(difficulty: IndexedDifficulty | null): string | null {
  return difficulty?.info.background == null
    ? null
    : beatmapSetFileUrl(difficulty.setId, difficulty.info.background);
}

/** The difficulty `source` (a replay or a beatmap) is of; undefined when the library has not it. */
export function sourceDifficulty(
  index: LibraryIndex,
  source: Exclude<ThumbnailSource, { kind: 'project' }>,
): IndexedDifficulty | null | undefined {
  if (source.kind === 'replay') {
    return index.replays.find((entry) => entry.id === source.replayId)?.difficulty;
  }
  return index.difficulties.get(difficultyKey(source.beatmap.setId, source.beatmap.md5));
}

/**
 * The data of `source` (a replay or a beatmap) as `index` lists it, with `skin` as the skin's
 * name and `ids` as the difficulty's `.osu` gives them; null when the library no longer has it.
 */
export function librarySourceData(
  index: LibraryIndex,
  source: Exclude<ThumbnailSource, { kind: 'project' }>,
  skin: string,
  ids: BeatmapIds | null,
): SourceData | null {
  if (source.kind === 'replay') {
    const replay = index.replays.find((entry) => entry.id === source.replayId);
    if (replay === undefined) return null;
    const { difficulty } = replay;
    const grade = gradeLetter(replay.grade);
    return {
      facts: replayFacts(replay.info, difficulty?.info ?? null, grade, skin, ids),
      backgroundUrl: backgroundOf(difficulty),
      avatarUrl: null,
      label: replayLabel(replay),
    };
  }
  const difficulty = index.difficulties.get(
    difficultyKey(source.beatmap.setId, source.beatmap.md5),
  );
  if (difficulty === undefined) return null;
  return {
    facts: beatmapFacts(difficulty.info, skin, ids),
    backgroundUrl: backgroundOf(difficulty),
    avatarUrl: null,
    label: difficultyLabel(difficulty),
  };
}
