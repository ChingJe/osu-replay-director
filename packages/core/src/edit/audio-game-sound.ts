/**
 * The game sound of the audio schedule asked for by beatmap time: what a viewer that plays the
 * play live (the playback screen) needs to hear the video as the export does. The schedule says,
 * for video time, which game sound items are heard and with which skin and `Ignore beatmap
 * hitsounds`; this answers the same for a moment of the beatmap, from the same entries, so that
 * the two cannot disagree about where the game sound is cut, disabled or muted.
 */

import type { AudioSchedule, Level } from './audio-schedule.ts';
import type { EditTimeline } from './edit-timeline.ts';
import { gainAt } from './gain-curve.ts';

/** What the game sound is heard with: the skin whose samples play, and whether the beatmap folder's are left out. */
export interface GameSound {
  /** The clip's own skin; null for a clip an earlier version stored (the skin the play was loaded with is meant). */
  readonly skinId: string | null;
  readonly ignoreBeatmapHitsounds: boolean;
}

/** Which game sound is heard at a moment of the beatmap. */
export interface GameSoundIndex {
  /** Every game sound the schedule hears: the samples a viewer has to have ready. */
  readonly all: readonly GameSound[];
  /**
   * The game sound heard at beatmap time `time`; `part` `fail` asks for the failsound (heard where
   * a failure sound is scheduled, whenever it starts). Null where the schedule has none: a part
   * the clips leave out, a disabled clip, a muted track. Where several are heard together, the
   * one on the topmost audio track. Makes no list and no object (the playback screen asks for
   * every frame).
   */
  at(time: number, part: 'play' | 'fail'): GameSound | null;
  /**
   * The level the video has at beatmap time `time` (the clip's gain, fades and volume line, its
   * track, the master, and the stem): the gain of a hit sound (`hit`, with the clip's Hit sounds
   * stem) and of a skin sound (`effect`, with its Effects stem) heard then. Writes into `out`
   * (nothing is allocated) and returns false, leaving `out` as it was, where `at` is null.
   */
  levelAt(time: number, part: 'play' | 'fail', out: SoundLevel): boolean;
  /**
   * The gain of the beatmap's song at beatmap time `time` in the video's mix: the play part of it
   * (the clip's and the track's level and fades with the Music stem). 0 where no game sound is
   * heard (the song is still the clock there, only silent).
   */
  musicAt(time: number): number;
  /**
   * The factor (0..1) the song's clock runs at relative to its own speed at beatmap time `time`:
   * below 1 only in the classic failure's wind-down, which slows the song (and its pitch) to a
   * stop from the failure on. 1 everywhere else.
   */
  songSpeedAt(time: number): number;
}

/** The gains `GameSoundIndex.levelAt` writes. */
interface SoundLevel {
  hit: number;
  effect: number;
}

/** `level` at video time `time`: its constant times each of its curves. */
function levelValue(level: Readonly<Level>, time: number): number {
  let value = level.constant;
  for (const curve of level.curves) value *= gainAt(curve, time);
  return value;
}

/** One stretch of the schedule that plays the beatmap: `[from, to)` of beatmap ms. */
interface Heard {
  readonly from: number;
  readonly to: number;
  /** The place of the item's audio track in the time line: a higher one is over a lower. */
  readonly rank: number;
  readonly sound: GameSound;
  /** Where the item is in the video (video ms at beatmap time `from`) and how fast it plays the beatmap. */
  readonly videoAt: number;
  readonly rate: number;
  readonly level: Readonly<Level>;
  /** The stems' constants: Hit sounds and Effects (a failsound has its Effects in `level`). */
  readonly hitStem: number;
  readonly effectStem: number;
  readonly musicStem: number;
}

/**
 * The game sound index of `schedule`, which `audioSchedule` made for `timeline`. A play item plays
 * the beatmap from `source.from` for `duration` video ms at `source.rate`; the failsound is the
 * one-shot of a failure item. A moment is heard with the topmost track's item; where one track
 * plays the same beatmap time twice (a stretch repeated), with the item that is later in the video.
 */
export function gameSoundIndex(
  schedule: Readonly<AudioSchedule>,
  timeline: Pick<EditTimeline, 'audio'>,
): GameSoundIndex {
  const rankOf = new Map(timeline.audio.map((track, index) => [track.id, index]));
  const rank = (track: string): number => rankOf.get(track) ?? -1;
  const play: Heard[] = [];
  for (const item of schedule.gameplay) {
    if (item.kind !== 'play') continue;
    const from = item.source.from;
    play.push({
      from,
      to: from + item.duration * item.source.rate,
      rank: rank(item.track),
      sound: { skinId: item.skinId, ignoreBeatmapHitsounds: item.ignoreBeatmapHitsounds },
      videoAt: item.at,
      rate: item.source.rate,
      level: item.level,
      hitStem: levelValue(item.stems.hitsounds, 0),
      effectStem: levelValue(item.stems.effects, 0),
      musicStem: levelValue(item.stems.music, 0),
    });
  }
  // The song after a failure: the failure items (the classic wind-down, the freeze's fade out).
  const ends: {
    readonly heard: Heard;
    readonly total: number;
    readonly wind: boolean;
  }[] = [];
  for (const item of schedule.gameplay) {
    if (item.kind !== 'fail') continue;
    ends.push({
      heard: {
        from: item.source.from,
        to: Infinity,
        rank: rank(item.track),
        sound: { skinId: item.skinId, ignoreBeatmapHitsounds: item.ignoreBeatmapHitsounds },
        videoAt: item.at,
        rate: item.source.rate,
        level: item.level,
        hitStem: 1,
        effectStem: 1,
        musicStem: levelValue(item.stems.music, 0),
      },
      total: item.duration,
      wind: item.windDown !== null,
    });
  }
  /** The failure item that has the song from `time` on (the topmost track's, the later one on a tie). */
  const ending = (time: number): (typeof ends)[number] | null => {
    let found: (typeof ends)[number] | null = null;
    for (const each of ends) {
      if (time >= each.heard.from && (found === null || each.heard.rank >= found.heard.rank)) {
        found = each;
      }
    }
    return found;
  };
  /**
   * Video ms into a failure item at beatmap time `time`, or null once it is over. The wind-down
   * runs at `rate · (1 − τ/total)`, so the beatmap time `time − from` has gone by when
   * `τ = total · (1 − √(1 − 2 (time − from) / (rate · total)))`; the freeze goes on at `rate`.
   */
  const intoEnd = (each: (typeof ends)[number], time: number): number | null => {
    const { from, rate } = each.heard;
    const gone = (time - from) / rate;
    if (each.wind) {
      const left = 1 - (2 * gone) / each.total;
      return left <= 0 ? each.total : each.total * (1 - Math.sqrt(left));
    }
    return gone < each.total ? gone : null;
  };
  const fail: Heard[] = [];
  for (const shot of schedule.oneShots) {
    if (shot.sample !== 'failsound') continue;
    fail.push({
      from: -Infinity,
      to: Infinity,
      rank: rank(shot.track),
      sound: { skinId: shot.skinId, ignoreBeatmapHitsounds: shot.ignoreBeatmapHitsounds },
      videoAt: shot.at,
      rate: 1,
      level: shot.level,
      hitStem: 1,
      effectStem: 1,
      musicStem: 0,
    });
  }
  const find = (time: number, part: 'play' | 'fail'): Heard | null => {
    let found: Heard | null = null;
    // The items run in the order of the video (`audioSchedule` sorts them by start), so on a tie the later one wins.
    for (const each of part === 'play' ? play : fail) {
      if (time >= each.from && time < each.to && (found === null || each.rank >= found.rank)) {
        found = each;
      }
    }
    return found;
  };
  return {
    all: [...play, ...fail].map((each) => each.sound),
    at: (time, part) => find(time, part)?.sound ?? null,
    songSpeedAt(time) {
      const each = find(time, 'play') === null ? ending(time) : null;
      if (each === null || !each.wind) return 1;
      const inside = intoEnd(each, time);
      return inside === null ? 1 : 1 - inside / each.total;
    },
    musicAt(time) {
      const found = find(time, 'play');
      if (found === null) {
        const each = ending(time);
        const inside = each === null ? null : intoEnd(each, time);
        if (each === null || inside === null) return 0;
        return levelValue(each.heard.level, each.heard.videoAt + inside) * each.heard.musicStem;
      }
      return (
        levelValue(found.level, found.videoAt + (time - found.from) / found.rate) * found.musicStem
      );
    },
    levelAt(time, part, out) {
      const found = find(time, part);
      if (found === null) return false;
      // A failsound's level is at the failure item's start, whatever the moment of the fail.
      const video =
        part === 'fail' ? found.videoAt : found.videoAt + (time - found.from) / found.rate;
      const level = levelValue(found.level, video);
      out.hit = level * found.hitStem;
      out.effect = level * found.effectStem;
      return true;
    },
  };
}
