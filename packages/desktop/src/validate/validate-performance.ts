/** Request checks of the star rating and pp channels (the `pp.*` channels of `IpcContract`). */
import { isMd5Hex, isPlainObject } from '@ord/core';
import type { IpcChannel } from '@ord/core';
import { hasExactKeys, isCount, isLibraryId, isMod } from './request-shapes.ts';

/** Most mods accepted in a pp request; real plays have far fewer. */
const MAX_MODS = 32;
/** Most judgement snapshots accepted in one `pp.play` request. */
const MAX_SNAPSHOTS = 100_000;
/** The fields of `ScoreStatistics`. */
const STATISTICS_KEYS = [
  'great',
  'ok',
  'meh',
  'miss',
  'largeTickHit',
  'largeTickMiss',
  'smallTickHit',
  'smallTickMiss',
  'sliderTailHit',
] as const;

const SNAPSHOT_KEYS = ['time', 'objects', 'maxCombo', 'statistics'];

/**
 * A `ScoreSnapshot` with non-negative integer counts and a finite time, and optionally a
 * non-negative integer `legacyTotalScore`.
 */
function isSnapshot(value: unknown): boolean {
  const withScore = isPlainObject(value) && Object.hasOwn(value, 'legacyTotalScore');
  if (withScore && !isCount(value.legacyTotalScore)) return false;
  return (
    hasExactKeys(value, withScore ? [...SNAPSHOT_KEYS, 'legacyTotalScore'] : SNAPSHOT_KEYS) &&
    typeof value.time === 'number' &&
    Number.isFinite(value.time) &&
    isCount(value.objects) &&
    isCount(value.maxCombo) &&
    hasExactKeys(value.statistics, STATISTICS_KEYS) &&
    STATISTICS_KEYS.every((key) => isCount((value.statistics as Record<string, unknown>)[key]))
  );
}

/** The fields of a `pp.difficulty` request: `beatmap` (set id and MD5) and `mods`. */
function hasBeatmapAndMods(value: Record<string, unknown>): boolean {
  const { beatmap, mods } = value;
  return (
    hasExactKeys(beatmap, ['setId', 'md5']) &&
    isLibraryId(beatmap.setId) &&
    isMd5Hex(beatmap.md5) &&
    Array.isArray(mods) &&
    mods.length <= MAX_MODS &&
    mods.every(isMod)
  );
}

function isDifficultyPerformanceRequest(value: unknown): boolean {
  return hasExactKeys(value, ['beatmap', 'mods']) && hasBeatmapAndMods(value);
}

/** As `pp.difficulty`, plus up to `MAX_SNAPSHOTS` snapshots in non-decreasing time order. */
function isPlayPerformanceRequest(value: unknown): boolean {
  if (!hasExactKeys(value, ['beatmap', 'mods', 'snapshots']) || !hasBeatmapAndMods(value)) {
    return false;
  }
  const { snapshots } = value;
  if (!Array.isArray(snapshots) || snapshots.length > MAX_SNAPSHOTS) return false;
  if (!snapshots.every(isSnapshot)) return false;
  return snapshots.every(
    (snapshot: { time: number }, index) =>
      index === 0 || snapshot.time >= snapshots[index - 1].time,
  );
}

type PerformanceChannel = Extract<IpcChannel, `pp.${string}`>;

export const PERFORMANCE_VALIDATORS: {
  readonly [C in PerformanceChannel]: (request: unknown) => boolean;
} = {
  'pp.difficulty': isDifficultyPerformanceRequest,
  'pp.play': isPlayPerformanceRequest,
};
