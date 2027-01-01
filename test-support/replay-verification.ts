/**
 * Measures how well the engine reproduces real replays: plays `.osr` files
 * on their beatmaps (found by MD5 in an osu! stable Songs folder) by the
 * rules of the client that recorded them, and compares the judgement
 * counts (a lazer replay: every statistic of its score information), max
 * combo and score with the replay's own record. Used by
 * `scripts/verify-replays.mjs` and the real-data tests. Player names are
 * never part of the report.
 */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
  assistedFrames,
  createGame,
  createRules,
  framesWithUpdates,
  parseBeatmap,
  parseOsr,
  processBeatmap,
  replayFrames,
  replayRulesOptions,
  unsupportedMods,
} from '../packages/core/src/index.ts';
import { playFrames } from '../packages/core/src/game/playback.ts';
import type { RuleSet } from '../packages/core/src/rules/types.ts';
import type {
  GameEvent,
  HitResult,
  HitStatistics,
  LazerHitResult,
  ProcessedBeatmap,
  Replay,
} from '../packages/core/src/index.ts';

/** The mods that change the beatmap, which `processBeatmap` applies. */
export const BEATMAP_CHANGING_MODS: readonly string[] = ['HR', 'EZ'];

/** The mods that leave a beatmap unchanged, which the rules support. */
export const UNCHANGED_BEATMAP_MODS: readonly string[] = [
  'NM',
  'NF',
  'HD',
  'DT',
  'NC',
  'HT',
  'SD',
  'PF',
  'SO',
  'TD',
  'FL',
];

/**
 * Stable versions from this build on judge object ends at frames only. The
 * report splits replays at it, but the rules do not need to: stable's rules
 * judge everything at frames for every version. It is a different boundary
 * from the spinner change of 2019-05-10 (`SPINNER_RULES_CHANGE` in the
 * core's stable rules), which the rules do apply by version.
 */
const ERA_BOUNDARY = 20190506;
/** How many of the engine's judgements and combo breaks a mismatch lists. */
const LISTED = 15;

/**
 * The values of a replay the engine is compared with: the header's 300,
 * 100, 50 and miss counts (`n300`, `n100`, `n50`, `miss`) of a stable
 * replay, or every statistic of a lazer replay under lazer's name, then
 * `maxCombo` and `score`.
 */
export type ComparedValues = Readonly<Record<string, number>>;

/** The values that are not judgement counts. */
const TOTALS = ['maxCombo', 'score'] as const;

/** Lazer's name of each result. */
const LAZER_NAMES: ReadonlyMap<HitResult, LazerHitResult> = new Map<HitResult, LazerHitResult>([
  [300, 'great'],
  [100, 'ok'],
  [50, 'meh'],
  [0, 'miss'],
  ['largeTickHit', 'large_tick_hit'],
  ['largeTickMiss', 'large_tick_miss'],
  ['smallTickHit', 'small_tick_hit'],
  ['smallTickMiss', 'small_tick_miss'],
  ['sliderTailHit', 'slider_tail_hit'],
  ['ignoreHit', 'ignore_hit'],
  ['ignoreMiss', 'ignore_miss'],
  ['smallBonus', 'small_bonus'],
  ['largeBonus', 'large_bonus'],
]);

/** The engine's statistics under lazer's names, without zeros. */
function lazerStatistics(statistics: Readonly<HitStatistics>): Record<string, number> {
  const named: Record<string, number> = {};
  for (const [result, name] of LAZER_NAMES) {
    const count = statistics[result] ?? 0;
    if (count > 0) named[name] = count;
  }
  return named;
}

/** How many replays matched, in total or in one category. */
export interface Tally {
  replays: number;
  /** The four judgement counts match. */
  counts: number;
  combo: number;
  /** Counts and max combo both match. */
  both: number;
  /** The score matches. */
  score: number;
}

export interface Mismatch {
  readonly file: string;
  readonly onlineScoreId: number | null;
  readonly beatmapMd5: string | null;
  readonly client: string;
  readonly version: number;
  readonly mods: string;
  readonly hasSpinners: boolean;
  readonly objects: number;
  readonly beatmapMaxCombo: number;
  /** Which values the engine has more (+) or fewer (-) of, e.g. `n300- n100+`. */
  readonly kind: string;
  readonly expected: ComparedValues;
  readonly got: ComparedValues;
  readonly engineFailed: boolean;
  readonly notGreat: readonly object[];
  readonly comboBreaks: readonly object[];
}

export interface ScoreMismatch {
  readonly file: string;
  readonly client: string;
  readonly version: number;
  readonly mods: string;
  readonly spinners: number;
  readonly expected: number;
  readonly got: number;
  readonly difference: number;
}

export interface VerificationReport {
  readonly played: number;
  readonly skipped: { client: number; mods: number; noBeatmap: number; error: number };
  readonly errors: { file: string; error: string }[];
  readonly overall: Tally;
  readonly byCategory: Record<string, Tally>;
  readonly mismatchKinds: Record<string, number>;
  readonly mismatches: Mismatch[];
  /** Replays whose counts and combo match but whose score does not. */
  readonly scoreMismatches: ScoreMismatch[];
}

export interface VerificationOptions {
  /** The folder of replays (searched recursively; symbolic links are followed). */
  readonly replayDir: string;
  /** Beatmap paths by MD5 (see `buildBeatmapIndex`). */
  readonly beatmaps: ReadonlyMap<string, string>;
  /** Which replays to play. Default: stable. */
  readonly client?: 'stable' | 'lazer' | 'all';
  /**
   * Replays whose mods (Classic aside, for stable replays) are all in this
   * list; `NM` stands for no mod. `null` for any mods the rules of the
   * replay's client support. Default: `UNCHANGED_BEATMAP_MODS`.
   */
  readonly mods?: readonly string[] | null;
  /**
   * Only replays with at least one of these mods (Classic aside); `NM`
   * stands for no mod. Default: no such condition.
   */
  readonly requireAny?: readonly string[];
  /** Play at most this many replays (in sorted file order). */
  readonly limit?: number;
  /**
   * For lazer replays: the real milliseconds between two of lazer's display
   * updates. Default: the rules' default.
   */
  readonly displayInterval?: number;
  /** Called after every replay played, with the number so far. */
  readonly onProgress?: (played: number) => void;
}

function listReplays(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        (entry.isFile() || entry.isSymbolicLink()) && entry.name.toLowerCase().endsWith('.osr'),
    )
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/**
 * The acronyms of a replay's mods; a stable replay's without Classic,
 * which only marks stable's rules there.
 */
function acronymsOf(replay: Replay): string[] {
  return replay.mods
    .map((mod) => mod.acronym)
    .filter((acronym) => replay.client === 'lazer' || acronym !== 'CL');
}

/**
 * The mods for grouping, e.g. `HDDT`; `NM` for none. A lazer mod with
 * settings other than the defaults is marked `*` (`DT*`).
 */
function modKey(replay: Replay): string {
  const acronyms = replay.mods
    .filter((mod) => replay.client === 'lazer' || mod.acronym !== 'CL')
    .map((mod) =>
      mod.settings && Object.keys(mod.settings).length > 0 ? `${mod.acronym}*` : mod.acronym,
    );
  return acronyms.length > 0 ? acronyms.join('') : 'NM';
}

function eraOf(replay: Replay): string {
  if (replay.client === 'lazer') return 'lazer';
  return replay.version < ERA_BOUNDARY ? `stable < ${ERA_BOUNDARY}` : `stable >= ${ERA_BOUNDARY}`;
}

/**
 * What the engine's events say about a mismatch: its results other than 300
 * (with the slider points it missed), and its combo breaks.
 */
function describeEvents(
  events: readonly GameEvent[],
  beatmap: ProcessedBeatmap,
): Pick<Mismatch, 'notGreat' | 'comboBreaks'> {
  const missedPoints = new Map<number, string[]>();
  for (const event of events) {
    if (event.type !== 'sliderPoint' || event.hit) continue;
    const list = missedPoints.get(event.objectIndex) ?? [];
    list.push(`${event.kind}@${Math.round(event.time)}`);
    missedPoints.set(event.objectIndex, list);
  }
  const notGreat: object[] = [];
  const comboBreaks: object[] = [];
  let previous: GameEvent | null = null;
  for (const event of events) {
    if (event.type === 'judgement' && event.result !== 300 && notGreat.length < LISTED) {
      const object = beatmap.hitObjects[event.objectIndex]!;
      notGreat.push({
        index: event.objectIndex,
        time: event.time,
        objectTime: object.time,
        kind: event.objectKind,
        result: event.result,
        ...(object.kind === 'slider'
          ? { missedPoints: missedPoints.get(event.objectIndex) ?? [] }
          : {}),
      });
    }
    if (event.type === 'comboBreak' && comboBreaks.length < LISTED) {
      const cause =
        previous?.type === 'sliderPoint'
          ? `slider ${previous.kind}`
          : previous?.type === 'judgement'
            ? `${previous.objectKind} ${previous.result}`
            : (previous?.type ?? null);
      comboBreaks.push({
        time: event.time,
        combo: event.combo,
        cause,
        index: previous && 'objectIndex' in previous ? previous.objectIndex : null,
      });
    }
    previous = event;
  }
  return { notGreat, comboBreaks };
}

/** The outcome of playing one replay on its beatmap by its client's rules. */
export interface PlayedReplay {
  readonly rules: RuleSet;
  readonly beatmap: ProcessedBeatmap;
  readonly events: GameEvent[];
  readonly failed: boolean;
  readonly got: ComparedValues;
}

/** What the replay itself records: see `ComparedValues`. */
function recordedValues(replay: Replay): ComparedValues {
  const counts: Record<string, number> = replay.lazer
    ? { ...replay.lazer.statistics }
    : {
        n300: replay.counts.n300,
        n100: replay.counts.n100,
        n50: replay.counts.n50,
        miss: replay.counts.miss,
      };
  return { ...counts, maxCombo: replay.maxCombo, score: replay.score };
}

/**
 * Plays `replay` on the beatmap in `beatmapText` by the rules of the client
 * that recorded it, for its mods and version, with the updates those rules
 * make between frames (lazer's: `displayInterval` real milliseconds apart,
 * by default the rules' default).
 */
export function playReplay(
  replay: Replay,
  beatmapText: string,
  displayInterval?: number,
): PlayedReplay {
  const rules = createRules({
    ...replayRulesOptions(replay),
    ...(displayInterval !== undefined ? { displayInterval } : {}),
  });
  const beatmap = processBeatmap(parseBeatmap(beatmapText, replay.client), { mods: rules.mods });
  const frames = assistedFrames(
    replayFrames(replay, beatmap.timeOffset),
    beatmap,
    rules,
    replay.client,
  );
  const first = frames[0]?.position;
  const game = createGame(beatmap, { rules, ...(first ? { cursor: first } : {}) });
  const events = playFrames(game, framesWithUpdates(frames, rules.updates));
  const counts = game.counts;
  const judged: Record<string, number> =
    replay.client === 'lazer'
      ? lazerStatistics(game.statistics)
      : {
          n300: counts.count300,
          n100: counts.count100,
          n50: counts.count50,
          miss: counts.countMiss,
        };
  return {
    rules,
    beatmap,
    events,
    failed: game.failed,
    got: { ...judged, maxCombo: game.maxCombo, score: game.score },
  };
}

/** Stable's counts in the order its score screen shows them, before the others. */
const STABLE_COUNTS = ['n300', 'n100', 'n50', 'miss'];

function countOrder(key: string): number {
  const index = STABLE_COUNTS.indexOf(key);
  return index < 0 ? STABLE_COUNTS.length : index;
}

/** The keys of `expected` and `got` (counts first, then the totals) whose values differ. */
function differingKeys(expected: ComparedValues, got: ComparedValues): string[] {
  const counts = [...new Set([...Object.keys(expected), ...Object.keys(got)])]
    .filter((key) => !(TOTALS as readonly string[]).includes(key))
    .sort((a, b) => countOrder(a) - countOrder(b) || (a < b ? -1 : a > b ? 1 : 0));
  return [...counts, ...TOTALS].filter((key) => (expected[key] ?? 0) !== (got[key] ?? 0));
}

function newTally(): Tally {
  return { replays: 0, counts: 0, combo: 0, both: 0, score: 0 };
}

interface Comparison {
  readonly countsMatch: boolean;
  readonly comboMatches: boolean;
  readonly scoreMatches: boolean;
}

function count(tally: Tally, result: Comparison): void {
  tally.replays++;
  if (result.countsMatch) tally.counts++;
  if (result.comboMatches) tally.combo++;
  if (result.countsMatch && result.comboMatches) tally.both++;
  if (result.scoreMatches) tally.score++;
}

/** Plays every replay of `options.replayDir` that the options select and compares. */
export function verifyReplays(options: VerificationOptions): VerificationReport {
  const client = options.client ?? 'stable';
  const allowedList = options.mods === undefined ? UNCHANGED_BEATMAP_MODS : options.mods;
  const allowed =
    allowedList === null ? null : new Set(allowedList.map((mod) => mod.trim().toUpperCase()));
  const required =
    options.requireAny === undefined
      ? null
      : new Set(options.requireAny.map((mod) => mod.trim().toUpperCase()));
  const limit = options.limit ?? Number.POSITIVE_INFINITY;
  const report: VerificationReport = {
    played: 0,
    skipped: { client: 0, mods: 0, noBeatmap: 0, error: 0 },
    errors: [],
    overall: newTally(),
    byCategory: {},
    mismatchKinds: {},
    mismatches: [],
    scoreMismatches: [],
  };
  let played = 0;

  for (const file of listReplays(options.replayDir)) {
    if (played >= limit) break;
    const name = path.relative(options.replayDir, file);
    let replay: Replay;
    try {
      replay = parseOsr(readFileSync(file));
    } catch (error) {
      report.skipped.error++;
      report.errors.push({ file: name, error: String(error) });
      continue;
    }
    if (client !== 'all' && replay.client !== client) {
      report.skipped.client++;
      continue;
    }
    const acronyms = acronymsOf(replay);
    const modsAllowed =
      allowed === null
        ? unsupportedMods(replay.mods, replay.client).length === 0
        : acronyms.length === 0
          ? allowed.has('NM')
          : acronyms.every((acronym) => allowed.has(acronym));
    const modsRequired =
      required === null ||
      (acronyms.length === 0
        ? required.has('NM')
        : acronyms.some((acronym) => required.has(acronym)));
    if (!modsAllowed || !modsRequired) {
      report.skipped.mods++;
      continue;
    }
    const beatmapPath = replay.beatmapMd5 ? options.beatmaps.get(replay.beatmapMd5) : undefined;
    if (!beatmapPath) {
      report.skipped.noBeatmap++;
      continue;
    }
    played++;
    options.onProgress?.(played);

    const expected = recordedValues(replay);
    let outcome: PlayedReplay;
    try {
      outcome = playReplay(replay, readFileSync(beatmapPath, 'utf8'), options.displayInterval);
    } catch (error) {
      report.errors.push({ file: name, error: String((error as Error)?.stack ?? error) });
      continue;
    }
    const { got, beatmap } = outcome;
    const spinners = beatmap.hitObjects.filter((object) => object.kind === 'spinner').length;
    const differing = differingKeys(expected, got);
    const result: Comparison = {
      countsMatch: differing.every((key) => (TOTALS as readonly string[]).includes(key)),
      comboMatches: !differing.includes('maxCombo'),
      scoreMatches: !differing.includes('score'),
    };
    count(report.overall, result);
    for (const category of [
      `client: ${replay.client}`,
      `mods: ${modKey(replay)}`,
      `version: ${eraOf(replay)}`,
      `spinners: ${spinners > 0 ? 'yes' : 'no'}`,
    ]) {
      report.byCategory[category] ??= newTally();
      count(report.byCategory[category], result);
    }
    if (result.countsMatch && result.comboMatches) {
      if (!result.scoreMatches) {
        report.scoreMismatches.push({
          file: name,
          client: replay.client,
          version: replay.version,
          mods: modKey(replay),
          spinners,
          expected: expected.score ?? 0,
          got: got.score ?? 0,
          difference: (got.score ?? 0) - (expected.score ?? 0),
        });
      }
      continue;
    }

    const kind = differing
      .filter((key) => key !== 'score')
      .map((key) => `${key}${(got[key] ?? 0) > (expected[key] ?? 0) ? '+' : '-'}`)
      .join(' ');
    report.mismatchKinds[kind] = (report.mismatchKinds[kind] ?? 0) + 1;
    report.mismatches.push({
      file: name,
      onlineScoreId: replay.lazer?.onlineId ?? replay.onlineScoreId,
      beatmapMd5: replay.beatmapMd5,
      client: replay.client,
      version: replay.version,
      mods: modKey(replay),
      hasSpinners: spinners > 0,
      objects: beatmap.hitObjects.length,
      beatmapMaxCombo: beatmap.maxCombo,
      kind,
      expected,
      got,
      engineFailed: outcome.failed,
      ...describeEvents(outcome.events, beatmap),
    });
  }
  return { ...report, played };
}
