/**
 * The values of the play a style pack reads (`hp`, `combo`, `hitError.marks`, …) as the HUD has
 * them at a frame: each name of the format's catalogue is read from the frame's `HudState`
 * (and its widget frame and sources). Only the names a pack reads are worked out. The values of
 * the beatmap's own timing and settings (the beat, kiai, breaks, difficulty) come from
 * `PackBeatmap`, the slider breaks from the play's history; a value whose data is not there (no
 * beatmap to look at, a calculation that has not loaded) reads as no value (null), a state as
 * false and a count as 0.
 */

import { formatAccuracy, gradeLetter, colourOfHex, STYLE_PACK_LIMITS } from '@ord/core';
import type {
  HitWindows,
  Item,
  LeaderboardRow,
  RulesClient,
  PackBeatmap,
  PackPlayData,
  ReplayRank,
  Value,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import { avatarOf } from '../../media/avatars.ts';
import { gradeColour } from '../../grade-colors.ts';
import { starColor } from '../../star-colors.ts';
import { formatStars } from '../info-format.ts';
import type { HudState } from '../../types.ts';

/** How far back the key presses of `keys.presses` reach, real ms. Their `start` and `end` are real ms of the play too, like `time`. */
const PRESS_WINDOW_MS = 10_000;

/** What a value is read from, at one frame. */
interface Frame {
  readonly state: Readonly<HudState>;
  readonly widgets: WidgetFrame | null;
  readonly sources: Readonly<WidgetSources> | null;
  readonly play: PackPlayData | null;
  readonly beatmap: PackBeatmap | null;
  /** Whether the beatmap has a background picture to show. */
  readonly hasBackground: boolean;
  readonly hitWindows: Readonly<HitWindows>;
  /** Beatmap ms, and beatmap ms per real ms. */
  readonly time: number;
  readonly rate: number;
}

type Reader = (frame: Frame) => Value;

function avatarRef(sources: Readonly<WidgetSources> | null, userId: number | null): Value {
  const sha256 = avatarOf(sources, userId);
  return sha256 === null ? null : { kind: 'image', source: 'avatar', id: sha256 };
}

/** The strain peaks as a list normalised to 0–1: aim and speed by the highest of either. */
function strainItems(frame: Frame): Value {
  const skills = frame.sources?.difficulty?.strains.skills;
  if (skills === undefined) return null;
  const aim = skills.aim ?? [];
  const speed = skills.speed ?? [];
  const count = Math.max(aim.length, speed.length);
  const highest = Math.max(0, ...aim, ...speed);
  if (count === 0 || highest === 0) return [];
  const items: Item[] = [];
  for (let i = 0; i < count; i++) {
    items.push({
      x: count === 1 ? 0 : i / (count - 1),
      aim: (aim[i] ?? 0) / highest,
      speed: (speed[i] ?? 0) / highest,
    });
  }
  return items;
}

/**
 * The recent presses of the two keys, oldest first. `start` and `end` are real ms of the play;
 * `beatmapStart` and `beatmapEnd` are the same instants in beatmap ms (a press still held ends
 * at the frame's time). At most the newest `STYLE_PACK_LIMITS.keyPresses` presses are listed. A
 * `repeat` draws the first items of a list up to its maximum, so a pack that wants the newest
 * ones cuts the list with `slice(keys.presses, -n)`.
 */
function pressItems(frame: Frame): Value {
  const history = frame.state.keyHistory;
  if (history == null) return null;
  const from = frame.time - PRESS_WINDOW_MS * frame.rate;
  const items: Item[] = [];
  history.presses.forEach((presses, index) => {
    for (let at = presses.length - 1; at >= 0; at--) {
      const press = presses[at]!;
      if (press.down > frame.time) continue;
      if (press.up < from) break;
      items.push({
        key: index + 1,
        start: press.down / frame.rate,
        end: Math.min(press.up, frame.time) / frame.rate,
        beatmapStart: press.down,
        beatmapEnd: Math.min(press.up, frame.time),
      });
    }
  });
  items.sort((a, b) => (a.start as number) - (b.start as number));
  return items.slice(-STYLE_PACK_LIMITS.keyPresses);
}

/** A grade's colour as the HUD draws it (`grade-colors.ts`). */
function gradeColourOf(grade: ReplayRank): Value {
  return colourOfHex(`#${gradeColour(grade).toString(16).padStart(6, '0')}`);
}

/**
 * The play's mods that say something about it: Classic is on every stable replay, so it goes
 * from a stable play's list. A leaderboard row has no client of its own (the website's scores
 * may be either), so its mods lose Classic whichever play it is.
 */
function shownMods(acronyms: readonly string[], stable: boolean): string[] {
  return acronyms.filter((acronym) => !(stable && acronym === 'CL'));
}

/** The play's mods, one item each (`acronym`), at most `STYLE_PACK_LIMITS.modListItems`. */
function modItems(frame: Frame): Value {
  const sources = frame.sources;
  if (sources === null) return null;
  return shownMods(
    sources.mods.map((mod) => mod.acronym),
    sources.client === 'stable',
  )
    .slice(0, STYLE_PACK_LIMITS.modListItems)
    .map((acronym): Item => ({ acronym }));
}

/** The rows of a leaderboard as the items of `leaderboard.rows`, at most `leaderboardRows` of them. */
export function leaderboardRowItems(
  rows: readonly LeaderboardRow[],
  sources: Readonly<WidgetSources> | null,
  client: RulesClient,
): Item[] {
  return rows.slice(0, STYLE_PACK_LIMITS.leaderboardRows).map((row): Item => ({
    rank: row.rank,
    name: row.username,
    avatar: avatarRef(sources, row.userId),
    pp: row.pp,
    score: row.score,
    accuracy: row.accuracy,
    combo: row.maxCombo,
    misses: row.misses,
    mods: row.mods.filter((mod) => mod !== 'CL').join(''),
    grade: gradeLetter(row.grade),
    gradeColour: gradeColourOf(row.grade),
    accuracyText: formatAccuracy(row.accuracy, client),
    live: row.live,
  }));
}

function leaderboardItems(frame: Frame): Value {
  const board = frame.widgets?.leaderboard;
  return board == null ? null : leaderboardRowItems(board.rows, frame.sources, frame.state.client);
}

const READERS: Readonly<Record<string, Reader>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Reader>, {
    time: (f: Frame) => f.time / f.rate,
    beatmapTime: (f: Frame) => f.time,
    rate: (f: Frame) => f.rate,
    client: (f: Frame) => f.state.client,
    failed: (f: Frame) => f.play?.failTime != null && f.time >= f.play.failTime,
    inBreak: (f: Frame) => f.beatmap?.inBreakAt(f.time) ?? false,
    'beat.index': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).index ?? null,
    'beat.phase': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).phase ?? null,
    'beat.length': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).length ?? null,
    'beat.inMeasure': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).inMeasure ?? null,
    bpm: (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).bpm ?? null,
    kiai: (f: Frame) => f.beatmap?.kiaiAt(f.time) ?? false,
    'player.name': (f: Frame) => f.sources?.playerName ?? null,
    'player.avatar': (f: Frame) => avatarRef(f.sources, f.sources?.player?.userId ?? null),
    'player.country': (f: Frame) => f.sources?.player?.countryCode ?? null,
    hp: (f: Frame) => f.state.health,
    combo: (f: Frame) => f.state.combo,
    'combo.max': (f: Frame) => f.state.maxCombo ?? f.state.combo,
    'beatmap.maxCombo': (f: Frame) => f.beatmap?.maxCombo ?? null,
    score: (f: Frame) => f.state.score,
    accuracy: (f: Frame) => f.state.accuracy,
    'accuracy.text': (f: Frame) => formatAccuracy(f.state.accuracy, f.state.client),
    grade: (f: Frame) => (f.widgets === null ? null : gradeLetter(f.widgets.grade)),
    'grade.colour': (f: Frame) => (f.widgets === null ? null : gradeColourOf(f.widgets.grade)),
    'hitError.ur': (f: Frame) => f.state.hitError.unstableRate,
    'hitError.average': (f: Frame) => f.state.hitError.average,
    'hitError.marks': (f: Frame) =>
      // The state has the latest first; a pack draws the oldest first, so the newest is on top.
      f.state.hitError.marks
        .map((mark): Item => ({ offset: mark.offset, result: mark.result, fade: mark.fade }))
        .reverse(),
    'windows.hit300': (f: Frame) => f.hitWindows.hit300,
    'windows.hit100': (f: Frame) => f.hitWindows.hit100,
    'windows.hit50': (f: Frame) => f.hitWindows.hit50,
    'count.great': (f: Frame) => f.state.judgements.count300,
    'count.ok': (f: Frame) => f.state.judgements.count100,
    'count.meh': (f: Frame) => f.state.judgements.count50,
    'count.miss': (f: Frame) => f.state.judgements.countMiss,
    'count.sliderBreak': (f: Frame) => f.play?.valueAt('count.sliderBreak', f.time) ?? 0,
    pp: (f: Frame) => f.widgets?.pp.current ?? null,
    'pp.fc': (f: Frame) => f.widgets?.pp.fc ?? null,
    'pp.ss': (f: Frame) => f.widgets?.pp.ss ?? null,
    stars: (f: Frame) => f.widgets?.stars ?? null,
    // The colour of the rating as it is written (rounded down to two decimals).
    'stars.colour': (f: Frame) =>
      f.widgets?.stars == null
        ? null
        : colourOfHex(starColor(Number(formatStars(f.widgets.stars)))),
    'k1.pressed': (f: Frame) => f.state.keys.down[0],
    'k2.pressed': (f: Frame) => f.state.keys.down[1],
    'k1.count': (f: Frame) => f.state.keys.counts[0],
    'k2.count': (f: Frame) => f.state.keys.counts[1],
    'k1.label': (f: Frame) => f.state.keys.labels[0],
    'k2.label': (f: Frame) => f.state.keys.labels[1],
    'keys.presses': pressItems,
    progress: (f: Frame) => f.widgets?.progress.fraction ?? f.state.songProgress?.progress ?? null,
    'progress.elapsed': (f: Frame) => f.widgets?.progress.elapsedMs ?? null,
    'progress.total': (f: Frame) => f.widgets?.progress.totalMs ?? null,
    'progress.intro': (f: Frame) =>
      f.widgets?.progress.intro ?? f.state.songProgress?.intro ?? false,
    strains: strainItems,
    'strains.position': (f: Frame) => f.widgets?.strainPosition ?? null,
    'leaderboard.rows': leaderboardItems,
    'leaderboard.liveRank': (f: Frame) => f.widgets?.leaderboard?.liveRank ?? null,
    'leaderboard.order': (f: Frame) =>
      f.widgets?.leaderboard == null ? null : (f.sources?.leaderboard?.order ?? 'pp'),
    'player.globalRank': (f: Frame) => f.sources?.player?.globalRank ?? null,
    'player.countryRank': (f: Frame) => f.sources?.player?.countryRank ?? null,
    'player.pp': (f: Frame) => f.sources?.player?.pp ?? null,
    'player.accuracy': (f: Frame) => f.sources?.player?.accuracy ?? null,
    'player.playCount': (f: Frame) => f.sources?.player?.playCount ?? null,
    'player.level': (f: Frame) => f.sources?.player?.level ?? null,
    'beatmap.title': (f: Frame) => f.sources?.playText?.title ?? null,
    'beatmap.artist': (f: Frame) => f.sources?.playText?.artist ?? null,
    'beatmap.version': (f: Frame) => f.sources?.playText?.diff ?? null,
    'beatmap.creator': (f: Frame) => f.sources?.playText?.mapper ?? null,
    'beatmap.stars': (f: Frame) => f.widgets?.stars ?? null,
    'beatmap.bpm': (f: Frame) => f.widgets?.bpm ?? null,
    'beatmap.length': (f: Frame) => f.beatmap?.lengthMs(f.rate) ?? null,
    'beatmap.cs': (f: Frame) => f.beatmap?.settings(f.rate).cs ?? null,
    'beatmap.ar': (f: Frame) => f.beatmap?.settings(f.rate).ar ?? null,
    'beatmap.od': (f: Frame) => f.beatmap?.settings(f.rate).od ?? null,
    'beatmap.hp': (f: Frame) => f.beatmap?.settings(f.rate).hp ?? null,
    // Null until the renderer has loaded the picture (or without one).
    'beatmap.background': (f: Frame): Value =>
      f.hasBackground ? { kind: 'image', source: 'beatmap', id: 'background' } : null,
    'play.mods': (f: Frame) => f.sources?.playText?.mods ?? null,
    'play.modList': modItems,
    'countdown.active': (f: Frame) => f.state.countdown !== null,
    'countdown.seconds': (f: Frame) => f.state.countdown?.remainingSeconds ?? null,
    'countdown.progress': (f: Frame) => f.state.countdown?.progress ?? null,
    'countdown.opacity': (f: Frame) => f.state.countdown?.alpha ?? null,
    'skip.visible': (f: Frame) => f.state.showSkip,
  }),
);

/**
 * Reads each of `names` for the frame of `state` at beatmap time `time` into `into` (the map
 * is emptied first). A name that is not in the catalogue is left out.
 */
export function readPackValues(
  into: Map<string, Value>,
  names: readonly string[],
  state: Readonly<HudState>,
  hitWindows: Readonly<HitWindows>,
  time: number,
  play: PackPlayData | null,
  beatmap: PackBeatmap | null = null,
  hasBackground = false,
): void {
  into.clear();
  const sources = state.widgetSources ?? null;
  // The play's rate and the key history's come from the same record of the session, so a pack
  // that lays out presses by `rate` agrees with the history's own clock rate.
  const rate =
    play?.clockRate ??
    state.keyHistory?.clockRate ??
    (sources !== null && sources.clockRate > 0 ? sources.clockRate : 1);
  const frame: Frame = {
    state,
    widgets: state.widgets ?? null,
    sources,
    play,
    beatmap,
    hasBackground,
    hitWindows,
    time,
    rate,
  };
  for (const name of names) {
    const read = READERS[name];
    if (read !== undefined) into.set(name, read(frame));
  }
}
