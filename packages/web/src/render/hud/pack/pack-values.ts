/**
 * The values of the play a style pack reads (`hp`, `combo`, `hitError.marks`, …) as the HUD has
 * them at a frame: each name of the format's catalogue is read from the frame's `HudState`
 * (and its widget frame and sources). Only the names a pack reads are worked out. A name the
 * application does not compute yet reads as the neutral value the format documents: false for
 * `inBreak` and `kiai`, 0 for `count.sliderBreak`, and no value (null) for the beat values and
 * the details of the beatmap that are not known here.
 */

import { formatAccuracy, gradeLetter, colourOfHex } from '@ord/core';
import type { HitWindows, Item, PackPlayData, Value, WidgetFrame, WidgetSources } from '@ord/core';
import { avatarOf } from '../../media/avatars.ts';
import { starColor } from '../../star-colors.ts';
import type { HudState } from '../../types.ts';

/** How far back the key presses of `keys.presses` reach, real ms. Their `start` and `end` are real ms of the play too, like `time`. */
const PRESS_WINDOW_MS = 10_000;

/** What a value is read from, at one frame. */
interface Frame {
  readonly state: Readonly<HudState>;
  readonly widgets: WidgetFrame | null;
  readonly sources: Readonly<WidgetSources> | null;
  readonly play: PackPlayData | null;
  readonly hitWindows: Readonly<HitWindows>;
  /** Beatmap ms, and beatmap ms per real ms. */
  readonly time: number;
  readonly rate: number;
}

type Reader = (frame: Frame) => Value;

const NEUTRAL_FALSE: Reader = () => false;
const NO_VALUE: Reader = () => null;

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

/** The recent presses of the two keys, oldest first; times are real ms of the play. */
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
      });
    }
  });
  return items.sort((a, b) => (a.start as number) - (b.start as number));
}

function leaderboardItems(frame: Frame): Value {
  const board = frame.widgets?.leaderboard;
  if (board == null) return null;
  return board.rows.map((row): Item => ({
    rank: row.rank,
    name: row.username,
    avatar: avatarRef(frame.sources, row.userId),
    pp: row.pp,
    score: row.score,
    accuracy: row.accuracy,
    combo: row.maxCombo,
    misses: row.misses,
    mods: row.mods.join(''),
    grade: gradeLetter(row.grade),
    live: row.live,
  }));
}

const READERS: Readonly<Record<string, Reader>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, Reader>, {
    time: (f: Frame) => f.time / f.rate,
    beatmapTime: (f: Frame) => f.time,
    rate: (f: Frame) => f.rate,
    client: (f: Frame) => f.state.client,
    failed: (f: Frame) => f.play?.failTime != null && f.time >= f.play.failTime,
    inBreak: NEUTRAL_FALSE,
    'beat.index': NO_VALUE,
    'beat.phase': NO_VALUE,
    'beat.length': NO_VALUE,
    'beat.inMeasure': NO_VALUE,
    bpm: (f: Frame) => f.widgets?.bpm ?? null,
    kiai: NEUTRAL_FALSE,
    'player.name': (f: Frame) => f.sources?.playerName ?? null,
    'player.avatar': (f: Frame) => avatarRef(f.sources, f.sources?.player?.userId ?? null),
    'player.country': (f: Frame) => f.sources?.player?.countryCode ?? null,
    hp: (f: Frame) => f.state.health,
    combo: (f: Frame) => f.state.combo,
    'combo.max': (f: Frame) => f.state.maxCombo ?? f.state.combo,
    'beatmap.maxCombo': (f: Frame) => f.sources?.difficulty?.maxCombo ?? null,
    score: (f: Frame) => f.state.score,
    accuracy: (f: Frame) => f.state.accuracy,
    'accuracy.text': (f: Frame) => formatAccuracy(f.state.accuracy, f.state.client),
    grade: (f: Frame) => (f.widgets === null ? null : gradeLetter(f.widgets.grade)),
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
    'count.sliderBreak': () => 0,
    pp: (f: Frame) => f.widgets?.pp.current ?? null,
    'pp.fc': (f: Frame) => f.widgets?.pp.fc ?? null,
    'pp.ss': (f: Frame) => f.widgets?.pp.ss ?? null,
    stars: (f: Frame) => f.widgets?.stars ?? null,
    'stars.colour': (f: Frame) =>
      f.widgets?.stars == null ? null : colourOfHex(starColor(f.widgets.stars)),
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
    'beatmap.length': (f: Frame) => f.widgets?.progress.totalMs ?? null,
    'beatmap.cs': NO_VALUE,
    'beatmap.ar': NO_VALUE,
    'beatmap.od': NO_VALUE,
    'beatmap.hp': NO_VALUE,
    'beatmap.background': NO_VALUE,
    'play.mods': (f: Frame) => f.sources?.playText?.mods ?? null,
    'countdown.active': (f: Frame) => f.state.countdown !== null,
    'countdown.seconds': (f: Frame) => f.state.countdown?.remainingSeconds ?? null,
    'countdown.progress': (f: Frame) => f.state.countdown?.progress ?? null,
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
): void {
  into.clear();
  const sources = state.widgetSources ?? null;
  const rate =
    play?.clockRate ??
    state.keyHistory?.clockRate ??
    (sources !== null && sources.clockRate > 0 ? sources.clockRate : 1);
  const frame: Frame = {
    state,
    widgets: state.widgets ?? null,
    sources,
    play,
    hitWindows,
    time,
    rate,
  };
  for (const name of names) {
    const read = READERS[name];
    if (read !== undefined) into.set(name, read(frame));
  }
}
