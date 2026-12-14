/**
 * The facts of a play an export's time line is cut from, as the player and the studio know them
 * (`playFactsOf`): where the playback starts (with the player's "skip intro"), where the play
 * ends or fails, and its speed; the beatmap's preview point.
 */

import { beatmapEndTime, clockRate, skipTargetTime, storyboardFailingSpans } from '@ord/core';
import { playAppearances } from '@ord/core/edit';
import type { PlayRecord, RuleSet } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import type { PlayData } from '../playback/load.ts';
import { playExtent, playbackStart } from '../playback/start-time.ts';

/** What the facts are worked out from. */
export interface PlayFactsSource {
  readonly data: PlayData;
  readonly rules: RuleSet;
  /** Where the playback starts before "skip intro" (`playRange`'s start). */
  readonly startTime: number;
  /** The length of the song, ms; null when there is no audio (the play's end then stands in). */
  readonly songLength: number | null;
}

/** What of a play's record the storyboard's Pass and Fail layers read. */
export type StoryboardRecord = Pick<PlayRecord, 'health' | 'initialHealth'>;

/**
 * The facts of the play of `source`; `failTime` is when it fails (null when it does not).
 * Without `record` the play is taken to pass throughout, as the storyboard reads it.
 */
export function playFactsOf(
  source: PlayFactsSource,
  skipIntro: boolean,
  failTime: number | null,
  record?: StoryboardRecord,
): PlayFacts {
  const { data, rules } = source;
  const play = playExtent(
    playbackStart(source.startTime, skipTargetTime(data.beatmap), skipIntro),
    beatmapEndTime(data.beatmap, rules),
    failTime,
    clockRate(rules.mods),
  );
  return {
    play,
    previewTime: data.parsed.general.previewTime,
    // Without audio the song is as long as the play: only a new time line's music reads it.
    songLength: Math.max(1, source.songLength ?? play.end),
    // Seen from where the attempt begins, whether or not the playback then skips the intro.
    appears: playAppearances(data.beatmap, source.startTime, play.clockRate),
    ...storyboardFactsOf(data, record),
  };
}

/**
 * What a play's facts say of the beatmap's storyboard: nothing when it has none. With the play's
 * `record`, when it is failing as the Pass and Fail layers read it.
 */
export function storyboardFactsOf(
  data: Pick<PlayData, 'storyboard'>,
  record?: StoryboardRecord,
): Pick<PlayFacts, 'storyboard' | 'storyboardFlashes' | 'storyboardFailing'> {
  if (data.storyboard == null) return {};
  const failing =
    record === undefined
      ? undefined
      : storyboardFailingSpans(data.storyboard.storyboard, record.health, record.initialHealth);
  return {
    storyboard: data.storyboard.contents,
    ...(data.storyboard.flashingLights ? { storyboardFlashes: true } : {}),
    ...(failing === undefined ? {} : { storyboardFailing: failing }),
  };
}
