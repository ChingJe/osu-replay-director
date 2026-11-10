/**
 * How long a track of an MP4 family file lasts and how fast its frames come, from the decode
 * time table (`stts`) and the movie fragments, without building the table of every sample: a
 * table of runs is read as runs, and the fragments are visited one sample at a time and
 * counted.
 */

import { FrameRateCounter } from '../frame-rate.ts';
import type { FrameRateFacts } from '../facts.ts';
import type { VideoReader } from '../reader.ts';
import { child, entries, head } from './boxes.ts';
import { walkFragments } from './fragments.ts';
import type { Mp4Movie, Mp4Track } from './movie.ts';

export interface TrackTiming {
  /** The number of samples. */
  frames: number;
  frameRate: FrameRateFacts | null;
  /** Where the track ends on the movie's clock, seconds: its delay, and its length from the media time it starts at. */
  seconds: number;
}

/** The timing of `track` of `movie`. */
export function trackTiming(reader: VideoReader, movie: Mp4Movie, track: Mp4Track): TrackTiming {
  const { head: info } = track;
  const counter = new FrameRateCounter();
  const stts = child(reader, info.stbl, 'stts');
  if (stts !== null) {
    const runs = head(reader, stts, 8).getUint32(4);
    const table = entries(reader, stts, stts.body + 8, runs, 8);
    for (let run = 0; run < runs; run++) {
      reader.part();
      counter.add(table.getUint32(run * 8 + 4), table.getUint32(run * 8));
    }
  }
  if (movie.fragmented) {
    walkFragments(reader, movie.moov, movie.top, info.id, Number.POSITIVE_INFINITY, (sample) => {
      counter.add(sample.duration);
    });
  }
  // The edit list says how long the track is shown (and the delays it starts with); without one
  // the track lasts as long as its samples.
  const samples = Math.max(0, counter.ticks - info.start) / info.timescale;
  return {
    frames: counter.frames,
    frameRate: counter.result(info.timescale),
    seconds: info.editSeconds ?? info.delay + samples,
  };
}
