/**
 * The cases of the look checks that come from real answers of the osu! API: players of every
 * rank tier and name shape, beatmaps of every kind, scores with unusual mods and leaderboard
 * places, recorded by category (see `LOCAL_FILES.apiFixturesVarietyManifest`). Each case becomes
 * what the looks are given in the application: the card's `SceneData` (through the server's
 * parsers of the answers and the scene builder of the player), the thumbnail's facts and the HUD's
 * values (the leaderboard rows through the live leaderboard and its items). The same shapes as the
 * made-up extreme data set (`extreme-data.ts`), so that the same checks run over both.
 *
 * The answers belong to other players and stay in the local data folder: a case is named by its
 * category in the manifest, never by a player, a beatmap or a score.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_BOARD_QUERY,
  formatAccuracy,
  gradeLetter,
  sceneValues,
  starColor,
} from '../packages/core/src/index.ts';
import type {
  LeaderboardSource,
  OsuBeatmap,
  OsuScore,
  OsuUser,
  ReplayGrade,
  RulesClient,
  SceneData,
  WidgetSources,
} from '../packages/core/src/index.ts';
import type { Grade } from '../packages/core/src/rules/types.ts';
import { liveLeaderboard } from '../packages/core/src/widgets/leaderboard.ts';
import { sceneFacts } from '../packages/core/src/thumbnail/thumbnail-data.ts';
import { colourOfHex } from '../packages/core/src/style-packs/run/values.ts';
import type { Item, Value } from '../packages/core/src/style-packs/run/values.ts';
import { mapBeatmap, mapScore, mapUser } from '../packages/server/src/osu-api/mapping.ts';
import { leaderboardSource } from '../packages/web/src/playback/board-pool.ts';
import { buildSceneData } from '../packages/web/src/scenes/build-scene-data.ts';
import type { SceneDataInput } from '../packages/web/src/scenes/build-scene-data.ts';
import {
  gradeColourOf,
  leaderboardRowItems,
} from '../packages/web/src/render/pack/leaderboard-items.ts';
import { LOCAL_FILES, localPath } from './local-data.ts';
import type { VarietyCase } from './variety-case.ts';
import { SAMPLE_USER, sampleSceneData } from './scene-data.ts';

/** The parts of the manifest the cases are made from (the facts the checks need are read from the answers). */
interface Manifest {
  players: { categories: string[]; userId: number; files: { user: string; best: string } }[];
  beatmaps: { category: string; beatmapId: number; files: { beatmap: string; scores: string } }[];
  scores: { category: string; scoreId: number; beatmapId: number; file: string; index: number }[];
  positions: {
    category: string;
    beatmapId: number;
    scoreId: number;
    position: number | null;
    boardFile: string;
  }[];
}

/** The engine's grade of a rank the website gives (it writes X where the engine writes SS). */
const GRADES: Readonly<Record<ReplayGrade, Grade>> = {
  XH: 'SSH',
  X: 'SS',
  SH: 'SH',
  S: 'S',
  A: 'A',
  B: 'B',
  C: 'C',
  D: 'D',
  F: 'F',
};

/** The hash a placeholder picture has: the layouts do not look at the image. */
const PLACEHOLDER_PICTURE = 'a'.repeat(64);

/** The time the thumbnail facts are made at (they use it only for a play with no date). */
const NOW = new Date(2026, 9, 13).getTime();

/** What the answers of a beatmap give of it that a play's scene reads. */
interface BeatmapParts {
  readonly website: OsuBeatmap | null;
  readonly text: Pick<SceneData['beatmap'], 'title' | 'artist' | 'version' | 'creator'>;
  readonly stars: number | null;
  readonly maxCombo: number | null;
  /** The difficulty settings and the length, when the answer has them. */
  readonly settings: Partial<Pick<SceneData['beatmap'], 'cs' | 'ar' | 'od' | 'hp' | 'lengthMs'>>;
  /** The beatmap's tempo, as the answer gives it. */
  readonly bpm: number | null;
}

type Json = Record<string, unknown>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** The beatmap parts of a beatmap answer (`BeatmapExtended` with its set) as the application reads it. */
function beatmapParts(raw: Json, set: Json | undefined): BeatmapParts {
  const beatmapset = set ?? (isJson(raw.beatmapset) ? raw.beatmapset : {});
  let website: OsuBeatmap | null = null;
  try {
    website = mapBeatmap(raw, beatmapset);
  } catch {
    // An answer that is not the whole beatmap (a score's compact one): the play has no website beatmap.
  }
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const length = numberOf(raw.total_length);
  const bpm = numberOf(raw.bpm);
  return {
    website,
    text: {
      title: text(beatmapset.title),
      artist: text(beatmapset.artist),
      version: text(raw.version),
      creator: text(beatmapset.creator),
    },
    stars: numberOf(raw.difficulty_rating),
    maxCombo: numberOf(raw.max_combo),
    settings: {
      ...(numberOf(raw.cs) === null ? {} : { cs: numberOf(raw.cs)! }),
      ...(numberOf(raw.ar) === null ? {} : { ar: numberOf(raw.ar)! }),
      ...(numberOf(raw.accuracy) === null ? {} : { od: numberOf(raw.accuracy)! }),
      ...(numberOf(raw.drain) === null ? {} : { hp: numberOf(raw.drain)! }),
      ...(length === null ? {} : { lengthMs: length * 1000 }),
    },
    bpm,
  };
}

/** What a case is made of before the application's builders turn it into the looks' inputs. */
interface Spec {
  readonly name: string;
  /** The player's profile; null: none (the card is drawn without the website). */
  readonly user: OsuUser | null;
  readonly topPlays: readonly OsuScore[] | null;
  readonly beatmap: BeatmapParts | null;
  /** The website's scores of the beatmap, best first; null: no leaderboard. */
  readonly board: readonly OsuScore[] | null;
  /** The score the play is (a made-up play when null). */
  readonly score: OsuScore | null;
}

/** The made-up play every case without a score of its own is: the sample's. */
const SAMPLE = sampleSceneData({ online: true, failed: false });

/** The play of a score: its client, mods, counts, accuracy, combo and grade. */
function playOf(score: OsuScore | null): SceneData['play'] {
  if (score === null) return SAMPLE.play;
  const stable = score.legacyScoreId !== null;
  return {
    ...SAMPLE.play,
    client: stable ? 'stable' : 'lazer',
    mods: score.mods,
    score: stable ? (score.legacyTotalScore ?? score.totalScore) : score.totalScore,
    accuracy: score.accuracy,
    maxCombo: score.maxCombo,
    counts: {
      count300: score.statistics.great,
      count100: score.statistics.ok,
      count50: score.statistics.meh,
      countMiss: score.statistics.miss,
    },
    grade: score.rank,
    auto: false,
  };
}

/** The widgets' sources of a case: what the player reads of the play (pp, stars, the board). */
function widgetsOf(
  spec: Spec,
  play: SceneData['play'],
  board: LeaderboardSource | null,
): WidgetSources {
  const pp = spec.score === null ? SAMPLE.play.pp : spec.score.pp;
  return {
    client: play.client,
    mods: play.mods,
    clockRate: 1,
    firstObjectTime: 1000,
    lastObjectEnd: 193_600,
    introStart: 0,
    bpm: [{ time: 0, value: spec.beatmap?.bpm ?? 180 }],
    difficulty: {
      starRating: spec.beatmap?.stars ?? SAMPLE.beatmap.stars ?? 0,
      maxCombo: spec.beatmap?.maxCombo ?? SAMPLE.beatmap.maxCombo ?? 0,
      ssPp: pp ?? SAMPLE.play.ssPp ?? 0,
      timedStars: [],
      // The sample's strain graph: the recording has no difficulty calculation of its own.
      strains: SAMPLE.beatmap.strains ?? {
        sectionMs: 400,
        startTime: 0,
        skills: { aim: [], speed: [] },
      },
      calculatorVersion: '2026.718.0',
    },
    performance:
      pp === null
        ? null
        : { points: [], finalPp: pp, fcPp: pp, ssPp: pp, calculatorVersion: '2026.718.0' },
    boards: () => board,
    player: spec.user,
    playerName: spec.user?.username ?? spec.score?.user.username ?? SAMPLE.player.name,
    avatars: [],
    markedFailTime: null,
    sliderBreakTimes: [],
  };
}

/** The HUD's values of a play: the player's and the beatmap's from the scene, the play's by the HUD's own names. */
function hudValues(
  scene: SceneData,
  rows: readonly Item[],
  liveRank: number | null,
): Record<string, Value> {
  const read = sceneValues(scene);
  const scene$ = (name: string): Value => read.get(name) ?? null;
  const { play, beatmap } = scene;
  const stars = beatmap.stars;
  return {
    'player.name': scene$('player.name'),
    'player.country': scene$('player.country'),
    'player.countryRank': scene$('player.countryRank'),
    'player.globalRank': scene$('player.globalRank'),
    'player.pp': scene$('player.pp'),
    'player.accuracy': scene$('player.accuracy'),
    'player.playCount': scene$('player.playCount'),
    'player.level': scene$('player.level'),
    'beatmap.title': scene$('beatmap.title'),
    'beatmap.artist': scene$('beatmap.artist'),
    'beatmap.version': scene$('beatmap.version'),
    'beatmap.creator': scene$('beatmap.creator'),
    'beatmap.bpm': beatmap.bpm.main,
    'beat.bpm': beatmap.bpm.main,
    'play.mods': scene$('play.mods'),
    'play.modList': scene$('play.modList'),
    score: play.score,
    accuracy: play.accuracy,
    'accuracy.text': formatAccuracy(play.accuracy, play.client),
    grade: gradeLetter(play.grade!),
    'grade.colour': gradeColourOf(play.grade!),
    combo: play.maxCombo,
    'combo.max': play.maxCombo,
    pp: play.pp,
    'pp.fcNow': play.fcPp,
    'pp.ss': play.ssPp,
    stars,
    'stars.text': scene$('beatmap.stars.text'),
    'beatmap.stars': stars,
    'beatmap.stars.text': scene$('beatmap.stars.text'),
    'stars.colour': stars === null ? null : colourOfHex(starColor(stars)),
    'progress.total': beatmap.lengthMs,
    'progress.elapsed': beatmap.lengthMs / 2,
    'count.great': play.counts.count300,
    'count.ok': play.counts.count100,
    'count.meh': play.counts.count50,
    'count.miss': play.counts.countMiss,
    'leaderboard.rows': rows as Item[],
    'leaderboard.liveRank': liveRank,
  };
}

/** The inputs of the looks for one case, through the application's builders. */
function caseOf(spec: Spec): VarietyCase {
  const play = playOf(spec.score);
  const client: RulesClient = play.client;
  const pp = spec.score === null ? SAMPLE.play.pp : spec.score.pp;
  const userId = spec.user?.userId ?? spec.score?.user.userId ?? null;
  const board =
    spec.board === null
      ? null
      : leaderboardSource(
          spec.board,
          DEFAULT_BOARD_QUERY.order,
          {
            client,
            hasPp: pp !== null,
            ...(spec.score === null
              ? {}
              : {
                  uploaded: {
                    userId,
                    pp,
                    score: spec.score.totalScore,
                    mods: play.mods.map((mod) => mod.acronym),
                    client,
                  },
                }),
          },
          '',
          // The website gives at most fifty scores: a board of fifty came back full.
          spec.board.length >= 50 ? [spec.board[spec.board.length - 1]!] : [],
        );
  const widgets = widgetsOf(spec, play, board);
  const { pp: ignoredPp, fcPp, ssPp, calculator, failed, sliderBreaks, ...playInput } = play;
  void [ignoredPp, fcPp, ssPp, calculator, failed, sliderBreaks];
  const { stars, maxCombo, strains, online, ...beatmapBase } = SAMPLE.beatmap;
  void [stars, maxCombo, strains, online];
  const parts = spec.beatmap;
  const input: SceneDataInput = {
    widgets,
    board,
    play: playInput,
    beatmap: {
      ...beatmapBase,
      ...(parts === null ? {} : parts.text),
      ...(parts === null ? {} : parts.settings),
      ...(parts?.bpm == null ? {} : { bpm: { main: parts.bpm, min: parts.bpm, max: parts.bpm } }),
    },
    playedAt: SAMPLE.player.playedAt,
    onlineBeatmap: parts === null ? SAMPLE.beatmap.online : parts.website,
    topPlays: spec.topPlays,
    pictures: [],
  };
  const scene = buildSceneData(input);
  const live =
    board === null
      ? null
      : liveLeaderboard(
          board,
          widgets,
          {
            score: play.score,
            accuracy: play.accuracy,
            combo: play.maxCombo,
            maxCombo: play.maxCombo,
            misses: play.counts.countMiss,
            health: 1,
            grade: GRADES[play.grade!],
          },
          pp,
          play.grade!,
        );
  // The rows as the HUD makes them from the play's sources: with the players' pictures (a
  // placeholder for each, the image does not matter to a layout) and, for a row whose picture
  // is missing, without.
  const pictured: WidgetSources = {
    ...widgets,
    avatars: (live?.rows ?? []).flatMap((row) =>
      row.userId === null ? [] : [{ userId: row.userId, sha256: PLACEHOLDER_PICTURE }],
    ),
  };
  const rowsOf = (sources: WidgetSources | null): Item[] =>
    live === null ? [] : leaderboardRowItems(live.rows, sources, client, undefined, userId);
  const at = live === null ? 0 : live.rows.findIndex((row) => row.live);
  return {
    name: spec.name,
    scene,
    hud: hudValues(scene, rowsOf(pictured), live?.liveRank ?? null),
    hudWithoutPictures: hudValues(scene, rowsOf(null), live?.liveRank ?? null),
    follow: { place: Math.max(0, at), known: live?.liveRank != null },
    thumbnail: sceneFacts(scene, 'Sample skin', NOW, null),
  };
}

/** The names of the cases: the categories of the manifest, numbered where one category has several. */
function numbered(names: readonly string[]): string[] {
  const total = new Map<string, number>();
  for (const name of names) total.set(name, (total.get(name) ?? 0) + 1);
  const seen = new Map<string, number>();
  return names.map((name) => {
    if (total.get(name) === 1) return name;
    const at = (seen.get(name) ?? 0) + 1;
    seen.set(name, at);
    return `${name}-${at}`;
  });
}

/**
 * Every case of the recording, in the manifest's order: its players, its beatmaps, its scores and
 * its leaderboard places. Throws when an answer is not what the manifest says it is.
 */
export function varietyCases(): VarietyCase[] {
  const manifestFile = localPath(LOCAL_FILES.apiFixturesVarietyManifest);
  const dir = path.dirname(manifestFile);
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
  const cache = new Map<string, unknown>();
  const read = (file: string): unknown => {
    if (!cache.has(file)) cache.set(file, JSON.parse(readFileSync(path.join(dir, file), 'utf8')));
    return cache.get(file);
  };
  const scoresOf = (file: string): Json[] => {
    const answer = read(file);
    const list = Array.isArray(answer) ? answer : isJson(answer) ? answer.scores : null;
    if (!Array.isArray(list)) throw new Error(`${file} lists no scores`);
    return list as Json[];
  };
  const boardOf = (file: string): OsuScore[] => scoresOf(file).map((score) => mapScore(score));
  const beatmapOf = (file: string): BeatmapParts => beatmapParts(read(file) as Json, undefined);
  const beatmapEntry = (id: number) => manifest.beatmaps.find((one) => one.beatmapId === id);
  // A case whose beatmap's board was not recorded (a player, a score on another beatmap) is ranked
  // among the scores of the first recorded board, so that every look with a list has real rows.
  const stock = boardOf(manifest.beatmaps[0]!.files.scores);
  const specs: Spec[] = [];
  const names: string[] = [];
  const add = (name: string, spec: Omit<Spec, 'name'>): void => {
    names.push(name);
    specs.push({ name, ...spec });
  };
  // The raw best scores by score id: a play that is on no board of the recording is one of these.
  const bestRaw = new Map<number, Json>();
  for (const one of manifest.players) {
    const rawBest = scoresOf(one.files.best);
    for (const raw of rawBest) bestRaw.set(raw.id as number, raw);
    const best = rawBest.map((score) => mapScore(score));
    const user = mapUser(read(one.files.user), 0);
    add(one.categories.join('+'), {
      user,
      topPlays: best,
      beatmap: null,
      board: stock,
      score: null,
    });
  }
  for (const one of manifest.beatmaps) {
    add(one.category, {
      user: SAMPLE_USER,
      topPlays: SAMPLE.online!.topPlays,
      beatmap: beatmapOf(one.files.beatmap),
      board: boardOf(one.files.scores),
      score: null,
    });
  }
  for (const one of manifest.scores) {
    const raw = scoresOf(one.file)[one.index]!;
    const score = mapScore(raw);
    const entry = beatmapEntry(one.beatmapId);
    const compact = isJson(raw.beatmap) ? raw.beatmap : {};
    add(one.category, {
      user: { ...SAMPLE_USER, userId: score.user.userId, username: score.user.username },
      topPlays: SAMPLE.online!.topPlays,
      beatmap:
        entry === undefined
          ? beatmapParts(compact, isJson(raw.beatmapset) ? raw.beatmapset : undefined)
          : beatmapOf(entry.files.beatmap),
      board: entry === undefined ? stock : boardOf(entry.files.scores),
      score,
    });
  }
  for (const one of manifest.positions) {
    const board = boardOf(one.boardFile);
    // A play that is not on its board is one of the player's best scores, found by its id.
    const raw =
      scoresOf(one.boardFile).find((score) => score.id === one.scoreId) ?? bestRaw.get(one.scoreId);
    if (raw === undefined) throw new Error(`The recording has no score for ${one.category}`);
    const score = mapScore(raw);
    const entry = beatmapEntry(one.beatmapId);
    add(one.category, {
      user: { ...SAMPLE_USER, userId: score.user.userId, username: score.user.username },
      topPlays: SAMPLE.online!.topPlays,
      beatmap:
        entry === undefined
          ? beatmapParts(
              isJson(raw.beatmap) ? raw.beatmap : {},
              isJson(raw.beatmapset) ? raw.beatmapset : undefined,
            )
          : beatmapOf(entry.files.beatmap),
      board,
      score,
    });
  }
  const unique = numbered(names);
  return specs.map((spec, at) => caseOf({ ...spec, name: unique[at]! }));
}
