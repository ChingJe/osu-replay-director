/**
 * The values of the play a style pack reads (`hp`, `combo`, `hitError.marks`, …) as the HUD has
 * them at a frame: each name of the format's catalogue is read from the frame's `HudState`
 * (and its widget frame and sources). Only the names a pack reads are worked out. The values of
 * the beatmap's own timing and settings (the beat, kiai, breaks, difficulty) come from
 * `PackBeatmap`, the slider breaks from the play's history; a value whose data is not there (no
 * beatmap to look at, a calculation that has not loaded) reads as no value (null), a state as
 * false and a count as 0.
 */

import {
  DEFAULT_BOARD_QUERY,
  formatAccuracy,
  playerPictureValue,
  playerValues,
  formatStars,
  gradeLetter,
  colourOfHex,
  flagRatio,
  flagValue,
  keyBpmAt,
  normalClockRate,
  shownStars,
  starColor,
  STYLE_PACK_LIMITS,
  valueAt,
} from '@ord/core';
import type {
  BoardQuery,
  HitWindows,
  Item,
  ModIconLookup,
  PackBeatmap,
  PackPlayData,
  PlayerOverrides,
  PlayerValues,
  Value,
  WidgetFrame,
  WidgetSources,
} from '@ord/core';
import {
  avatarRef,
  gradeColourOf,
  leaderboardRowItems,
  leaderboardRowMods,
} from './leaderboard-items.ts';
import { modItems } from './mod-items.ts';
import { pressItems, usedKeyItems, usedPressItems } from './press-items.ts';
import { readingPeak, strainItems } from './strain-items.ts';
import type { HudSide, HudState } from '../types.ts';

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
  /** The board the element that reads the values ranks the play among: its own Data. */
  readonly board: Readonly<BoardQuery>;
  /** The player values the element shows in place of the data's: its own. */
  readonly player: Readonly<PlayerOverrides> | undefined;
  /** The icons of the skin its clip chose for mods; null when the clip chose none. */
  readonly icons: ModIconLookup | null;
  /** Whether the style writes a speed of its own beside the mods (`writesSpeedBeside`). */
  readonly speedBeside: boolean;
}

type Reader = (frame: Frame) => Value;

function leaderboardItems(frame: Frame): Value {
  const board = frame.widgets?.board(frame.board);
  return board == null
    ? null
    : leaderboardRowItems(
        board.rows,
        frame.sources,
        frame.state.client,
        frame.player,
        frame.icons,
        frame.speedBeside,
      );
}

function leaderboardMods(frame: Frame): Value {
  const board = frame.widgets?.board(frame.board);
  return board == null ? null : leaderboardRowMods(board.rows, frame.icons, frame.speedBeside);
}

/**
 * The player as the element shows them: the website's values with the element's own on top. Before
 * the data is read the element's own values still show (over no data); null when it has none.
 */
function shownPlayer(frame: Frame): PlayerValues | null {
  const { sources, player } = frame;
  if (sources !== null) {
    return playerValues(player, { name: sources.playerName, online: sources.player });
  }
  return player === undefined ? null : playerValues(player, { name: '', online: null });
}

/** When `play` stopped on a fail, once `time` has come to it; null before and without one. */
function stoppedBy(play: Frame['play'], time: number): number | null {
  const at = play?.stoppedTime ?? null;
  return at !== null && time >= at ? at : null;
}

function sideStoppedAt(side: HudSide | undefined): number | null {
  return side === undefined ? null : stoppedBy(side.state.packPlay?.get() ?? null, side.glideTime);
}

/** The side's score out of a million where its numbers are. */
export function sideScore(side: HudSide | undefined): number | null {
  const scores = side?.state.standardisedScores;
  return side === undefined || !scores ? null : valueAt(scores(), side.glideTime, 0);
}

const READERS: Readonly<Record<string, Reader>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Reader>, {
    time: (f: Frame) => f.time / f.rate,
    beatmapTime: (f: Frame) => f.time,
    rate: (f: Frame) => f.rate,
    'rate.normal': (f: Frame) => (f.sources === null ? null : normalClockRate(f.sources.mods)),
    client: (f: Frame) => f.state.client,
    failed: (f: Frame) => f.play?.failTime != null && f.time >= f.play.failTime,
    'failed.time': (f: Frame) => stoppedBy(f.play, f.time),
    inBreak: (f: Frame) => f.beatmap?.inBreakAt(f.time) ?? false,
    'beat.index': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).index ?? null,
    'beat.phase': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).phase ?? null,
    'beat.length': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).length ?? null,
    'beat.inMeasure': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).inMeasure ?? null,
    'beat.bpm': (f: Frame) => f.beatmap?.beatAt(f.time, f.rate).bpm ?? null,
    kiai: (f: Frame) => f.beatmap?.kiaiAt(f.time) ?? false,
    // With no data and no name typed there is no name (not an empty one).
    'player.name': (f: Frame) =>
      f.sources === null && f.player?.name === undefined ? null : (shownPlayer(f)?.name ?? null),
    'player.avatar': (f: Frame) => {
      const shown = shownPlayer(f);
      return shown === null
        ? null
        : playerPictureValue(shown.avatar, () =>
            avatarRef(f.sources, f.sources?.player?.userId ?? null),
          );
    },
    'player.country': (f: Frame) => shownPlayer(f)?.country ?? null,
    'player.flag': (f: Frame) => flagValue(shownPlayer(f)?.country),
    'player.flag.ratio': (f: Frame) => flagRatio(shownPlayer(f)?.country),
    hp: (f: Frame) => f.state.health,
    combo: (f: Frame) => f.state.combo,
    'combo.max': (f: Frame) => f.state.maxCombo ?? f.state.combo,
    'beatmap.maxCombo': (f: Frame) => f.beatmap?.maxCombo ?? null,
    score: (f: Frame) => f.state.score,
    accuracy: (f: Frame) => f.state.accuracy,
    'accuracy.text': (f: Frame) => formatAccuracy(f.state.accuracy, f.state.client),
    grade: (f: Frame) => (f.widgets === null ? null : gradeLetter(f.widgets.grade)),
    'grade.colour': (f: Frame) => (f.widgets === null ? null : gradeColourOf(f.widgets.grade)),
    'hitError.unstableRate': (f: Frame) => f.state.hitError.unstableRate,
    'hitError.average': (f: Frame) => f.state.hitError.average,
    'hitError.marks': (f: Frame) =>
      // The state has the latest first; a pack draws the oldest first, so the newest is on top.
      f.state.hitError.marks
        .map((mark): Item => ({ offset: mark.offset, result: mark.result, fade: mark.fade }))
        .reverse(),
    'hitError.bins': (f: Frame) =>
      f.state.hitError.bins?.slice(0, STYLE_PACK_LIMITS.hitErrorBins).map((bin): Item => ({
        offset: bin.offset,
        count: bin.count,
        height: bin.height,
        result: bin.result,
        lit: bin.lit,
      })) ?? null,
    'hitWindow.great': (f: Frame) => f.hitWindows.hit300,
    'hitWindow.ok': (f: Frame) => f.hitWindows.hit100,
    'hitWindow.meh': (f: Frame) => f.hitWindows.hit50,
    'count.great': (f: Frame) => f.state.judgements.count300,
    'count.ok': (f: Frame) => f.state.judgements.count100,
    'count.meh': (f: Frame) => f.state.judgements.count50,
    'count.miss': (f: Frame) => f.state.judgements.countMiss,
    'count.sliderBreak': (f: Frame) => f.play?.valueAt('count.sliderBreak', f.time) ?? 0,
    pp: (f: Frame) => f.widgets?.pp.current ?? null,
    'pp.fc': (f: Frame) => f.widgets?.pp.fc ?? null,
    'pp.fcNow': (f: Frame) => f.widgets?.pp.fcNow ?? null,
    'pp.ss': (f: Frame) => f.widgets?.pp.ss ?? null,
    stars: (f: Frame) => f.widgets?.stars ?? null,
    // The text and the colour come from the same rounded rating, so they always agree.
    'stars.text': (f: Frame) => (f.widgets?.stars == null ? null : formatStars(f.widgets.stars)),
    'stars.colour': (f: Frame) =>
      f.widgets?.stars == null ? null : colourOfHex(starColor(shownStars(f.widgets.stars))),
    'k1.pressed': (f: Frame) => f.state.keys.down[0],
    'k2.pressed': (f: Frame) => f.state.keys.down[1],
    'k1.count': (f: Frame) => f.state.keys.counts[0],
    'k2.count': (f: Frame) => f.state.keys.counts[1],
    'k1.bpm': (f: Frame) =>
      f.state.keyHistory == null ? null : keyBpmAt(f.state.keyHistory.presses, 0, f.time, f.rate),
    'k2.bpm': (f: Frame) =>
      f.state.keyHistory == null ? null : keyBpmAt(f.state.keyHistory.presses, 1, f.time, f.rate),
    'k1.sinceDown': (f: Frame) => f.play?.since('k1.down', f.time, f.state.glideTime) ?? null,
    'k2.sinceDown': (f: Frame) => f.play?.since('k2.down', f.time, f.state.glideTime) ?? null,
    'k1.sinceUp': (f: Frame) => f.play?.since('k1.up', f.time, f.state.glideTime) ?? null,
    'k2.sinceUp': (f: Frame) => f.play?.since('k2.up', f.time, f.state.glideTime) ?? null,
    'k1.label': (f: Frame) => f.state.keys.labels[0],
    'k2.label': (f: Frame) => f.state.keys.labels[1],
    'keys.presses': (f: Frame) => pressItems(f.state.keyHistory, f.time, f.rate),
    'keys.used': (f: Frame) => usedKeyItems(f.state, f.time),
    'keys.usedPresses': (f: Frame) => usedPressItems(f.state.keyHistory, f.time, f.rate),
    progress: (f: Frame) => f.widgets?.progress.fraction ?? f.state.songProgress?.progress ?? null,
    'progress.elapsed': (f: Frame) => f.widgets?.progress.elapsedMs ?? null,
    'progress.total': (f: Frame) => f.widgets?.progress.totalMs ?? null,
    'progress.intro': (f: Frame) =>
      f.widgets?.progress.intro ?? f.state.songProgress?.intro ?? false,
    strains: (f: Frame) => strainItems(f.sources?.difficulty?.strains),
    'strains.readingPeak': (f: Frame) => readingPeak(f.sources?.difficulty?.strains),
    'strains.position': (f: Frame) => f.widgets?.strainPosition ?? null,
    'leaderboard.rows': leaderboardItems,
    'leaderboard.rowMods': leaderboardMods,
    'leaderboard.liveRank': (f: Frame) =>
      f.player !== undefined && Object.hasOwn(f.player, 'place')
        ? (f.player.place ?? null)
        : (f.widgets?.board(f.board)?.liveRank ?? null),
    'leaderboard.order': (f: Frame) =>
      f.widgets?.board(f.board) == null ? null : (f.sources?.boards(f.board)?.order ?? 'pp'),
    'leaderboard.filter': (f: Frame) =>
      f.widgets?.board(f.board) == null ? null : (f.sources?.boards(f.board)?.filter ?? ''),
    'player.globalRank': (f: Frame) => shownPlayer(f)?.globalRank ?? null,
    'player.countryRank': (f: Frame) => shownPlayer(f)?.countryRank ?? null,
    'player.pp': (f: Frame) => shownPlayer(f)?.pp ?? null,
    'player.accuracy': (f: Frame) => shownPlayer(f)?.accuracy ?? null,
    'player.playCount': (f: Frame) => shownPlayer(f)?.playCount ?? null,
    'player.level': (f: Frame) => shownPlayer(f)?.level ?? null,
    'beatmap.title': (f: Frame) => f.sources?.playText?.title ?? null,
    'beatmap.artist': (f: Frame) => f.sources?.playText?.artist ?? null,
    'beatmap.version': (f: Frame) => f.sources?.playText?.diff ?? null,
    'beatmap.creator': (f: Frame) => f.sources?.playText?.mapper ?? null,
    'beatmap.stars': (f: Frame) => f.sources?.difficulty?.starRating ?? null,
    'beatmap.stars.text': (f: Frame) =>
      f.sources?.difficulty == null ? null : formatStars(f.sources.difficulty.starRating),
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
    'play.modList': (f: Frame) => modItems(f.sources, f.icons, f.speedBeside),
    'play.hasModIcons': (f: Frame) =>
      f.icons !== null &&
      ((modItems(f.sources, f.icons, f.speedBeside) as readonly Item[] | null) ?? []).some(
        (mod) => mod.icon !== undefined,
      ),
    'left.pp': (f: Frame) => f.state.sides?.left.state.widgets?.pp.current ?? null,
    'right.pp': (f: Frame) => f.state.sides?.right.state.widgets?.pp.current ?? null,
    'left.score': (f: Frame) => sideScore(f.state.sides?.left),
    'right.score': (f: Frame) => sideScore(f.state.sides?.right),
    'left.failed.time': (f: Frame) => sideStoppedAt(f.state.sides?.left),
    'right.failed.time': (f: Frame) => sideStoppedAt(f.state.sides?.right),
    'countdown.active': (f: Frame) => f.state.countdown !== null,
    'countdown.seconds': (f: Frame) => f.state.countdown?.remainingSeconds ?? null,
    'countdown.progress': (f: Frame) => f.state.countdown?.progress ?? null,
    'countdown.opacity': (f: Frame) => f.state.countdown?.alpha ?? null,
    'skip.visible': (f: Frame) => f.state.showSkip,
    'cursor.x': (f: Frame) => f.state.cursor?.x ?? null,
    'cursor.y': (f: Frame) => f.state.cursor?.y ?? null,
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
  board: Readonly<BoardQuery> = DEFAULT_BOARD_QUERY,
  player?: Readonly<PlayerOverrides>,
  icons: ModIconLookup | null = null,
  speedBeside = false,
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
    board,
    player,
    icons,
    speedBeside,
  };
  for (const name of names) {
    const read = READERS[name];
    if (read !== undefined) into.set(name, read(frame));
  }
}
