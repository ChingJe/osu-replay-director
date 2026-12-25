/**
 * How long the video becomes under other mods of an Auto play: the project's time line is fitted
 * to the play those mods make, by the very function the studio fits it with when the mods are
 * applied (`fitTimelineToPlay`), and the end of the result is the length. Nothing is changed, so
 * the number the picker shows is the one the project gets.
 */

import type { AppliedMod } from '@ord/core';
import { fitTimelineToPlay, timelineEnd, onePlay } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { playFactsOf } from '../export/play-facts.ts';
import { processedFor } from '../playback/auto-mods-edit.ts';
import { autoRules } from '../playback/auto-play.ts';
import type { PlayData } from '../playback/load.ts';
import { playRange } from '../playback/playback-setup.ts';

/** What the length is worked out from. */
export interface AutoModsVideoSource {
  /** The play's data; its processed beatmap is the one of the mods it was loaded with. */
  readonly data: PlayData;
  /** The song's length, ms; null without audio. */
  readonly songLength: number | null;
  /** Whether the playback skips the intro. */
  skipIntro(): boolean;
  /** The project's time line as it is now; null before there is one. */
  timeline(): Readonly<EditTimeline> | null;
}

export class AutoModsVideo {
  private readonly source: AutoModsVideoSource;

  constructor(source: AutoModsVideoSource) {
    this.source = source;
  }

  /** The video's length now, ms; null before the project has a time line. */
  currentMs(): number | null {
    const timeline = this.source.timeline();
    return timeline === null ? null : timelineEnd(timeline);
  }

  /**
   * The video's length, ms, once `mods` are applied; null before the project has a time line, or
   * when the play they make is too short to fit it to (the project would make a new time line).
   */
  lengthWith(mods: readonly AppliedMod[]): number | null {
    const timeline = this.source.timeline();
    if (timeline === null) return null;
    const { data } = this.source;
    const rules = autoRules(mods);
    const made: PlayData = { ...data, beatmap: processedFor(this.source.data.parsed, mods) };
    const { startTime } = playRange(made, rules);
    const facts = playFactsOf(
      { data: made, rules, startTime, songLength: this.source.songLength },
      this.source.skipIntro(),
      null,
    );
    try {
      return timelineEnd(fitTimelineToPlay(timeline, onePlay(facts)));
    } catch (error) {
      if (error instanceof RangeError) return null;
      throw error;
    }
  }
}
