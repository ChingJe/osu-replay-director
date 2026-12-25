/**
 * The facts of a play an export's time line is cut from, as the player and the studio know them
 * (`playFactsOf`): where the playback starts (with the player's "skip intro"), where the play
 * ends or fails, and its speed; the beatmap's preview point.
 */

import { beatmapEndTime, clockRate, skipTargetTime, storyboardFailingSpans } from '@ord/core';
import { cursorPathOf, playAppearances } from '@ord/core/edit';
import type { GameEvent, GameFrame, PlayRecord, RuleSet } from '@ord/core';
import type { PlayFacts } from '@ord/core/edit';
import type { PlayData } from '../playback/load.ts';
import { playExtent, playbackStart } from '../playback/start-time.ts';
import { triggerEventsOf } from '../playback/trigger-events.ts';

/** What the facts are worked out from. */
export interface PlayFactsSource {
  readonly data: PlayData;
  readonly rules: RuleSet;
  /** Where the playback starts before "skip intro" (`playRange`'s start). */
  readonly startTime: number;
  /** The length of the song, ms; null when there is no audio (the play's end then stands in). */
  readonly songLength: number | null;
  /** The play's frames, which give its cursor; absent: the facts have none. */
  readonly frames?: readonly GameFrame[];
}

/** What of a play's record the storyboard's Pass and Fail layers read. */
export type StoryboardRecord = Pick<PlayRecord, 'health' | 'initialHealth'>;

/**
 * The facts of the play of `source`; `failTime` is when it fails (null when it does not).
 * Without `record` the play is taken to pass throughout, as the storyboard reads it, and to have
 * its result at its end; without
 * `events` (every event of the play) its triggers never fire.
 */
export function playFactsOf(
  source: PlayFactsSource,
  skipIntro: boolean,
  failTime: number | null,
  record?: StoryboardRecord & Pick<PlayRecord, 'endTime'>,
  events?: readonly GameEvent[],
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
    ...decidedAtOf(record),
    ...storyboardFactsOf(data, record, events),
    ...(source.frames === undefined ? {} : { cursor: cursorPathOf(source.frames) }),
  };
}

/** When the play of `record` had its result: nothing where the run did not get that far. */
export function decidedAtOf(
  record: Pick<PlayRecord, 'endTime'> | undefined,
): Pick<PlayFacts, 'decidedAt'> {
  return record?.endTime == null ? {} : { decidedAt: record.endTime };
}

/**
 * What a play's facts say of the beatmap's storyboard: nothing when it has none. With the play's
 * `record`, when it is failing as the Pass and Fail layers and the `Passing` and `Failing`
 * triggers read it; with its `events`, what its other triggers wait for (only when a picture
 * of the storyboard has a trigger group).
 */
export function storyboardFactsOf(
  data: Pick<PlayData, 'storyboard'> & Partial<Pick<PlayData, 'beatmap'>>,
  record?: StoryboardRecord,
  events?: readonly GameEvent[],
): Pick<
  PlayFacts,
  'storyboard' | 'storyboardFlashes' | 'storyboardFailing' | 'storyboardTriggers'
> {
  if (data.storyboard == null) return {};
  const failing =
    record === undefined
      ? undefined
      : storyboardFailingSpans(
          data.storyboard.storyboard,
          record.health,
          record.initialHealth,
          data.storyboard.contents.triggers === true,
        );
  return {
    storyboard: data.storyboard.contents,
    ...(data.storyboard.flashingLights ? { storyboardFlashes: true } : {}),
    ...(failing === undefined ? {} : { storyboardFailing: failing }),
    ...(events !== undefined &&
    data.beatmap !== undefined &&
    data.storyboard.contents.triggers === true
      ? { storyboardTriggers: triggerEventsOf(events, data.beatmap) }
      : {}),
  };
}
