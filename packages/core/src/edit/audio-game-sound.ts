/**
 * The game sound of the audio schedule asked for by beatmap time: what a viewer that plays the
 * play live (the playback screen) needs to hear the video as the export does. The schedule says,
 * for video time, which game sound items are heard and with which skin and `Ignore beatmap
 * hitsounds`; this answers the same for a moment of the beatmap, from the same entries, so that
 * the two cannot disagree about where the game sound is cut, disabled or muted.
 */

import type { AudioSchedule } from './audio-schedule.ts';
import type { EditTimeline } from './edit-timeline.ts';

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
}

/** One stretch of the schedule that plays the beatmap: `[from, to)` of beatmap ms. */
interface Heard {
  readonly from: number;
  readonly to: number;
  /** The place of the item's audio track in the time line: a higher one is over a lower. */
  readonly rank: number;
  readonly sound: GameSound;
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
    });
  }
  const fail: Heard[] = [];
  for (const shot of schedule.oneShots) {
    if (shot.sample !== 'failsound') continue;
    fail.push({
      from: -Infinity,
      to: Infinity,
      rank: rank(shot.track),
      sound: { skinId: shot.skinId, ignoreBeatmapHitsounds: shot.ignoreBeatmapHitsounds },
    });
  }
  return {
    all: [...play, ...fail].map((each) => each.sound),
    at(time, part) {
      let found: Heard | null = null;
      // The items run in the order of the video (`audioSchedule` sorts them by start), so on a tie the later one wins.
      for (const each of part === 'play' ? play : fail) {
        if (time >= each.from && time < each.to && (found === null || each.rank >= found.rank)) {
          found = each;
        }
      }
      return found?.sound ?? null;
    },
  };
}
