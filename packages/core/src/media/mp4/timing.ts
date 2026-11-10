/**
 * How long the tracks of an MP4 family file last and how fast their frames come, from the decode
 * time table (`stts`) and the movie fragments, without building the table of every sample: a
 * table of runs is read as runs, a part at a time, and the fragments are visited once for all the
 * tracks that need them, one sample at a time, and counted.
 *
 * A file that has samples in its tables and fragments after them (a hybrid MP4 that was
 * finalized) is read from its tables: they hold every sample.
 */

import { FrameRateCounter } from '../frame-rate.ts';
import type { FrameRateFacts } from '../facts.ts';
import { MEDIA_LIMITS } from '../limits.ts';
import type { VideoReader } from '../reader.ts';
import { damaged } from '../reader.ts';
import { child, head } from './boxes.ts';
import { walkFragments } from './fragments.ts';
import type { Mp4Movie, Mp4Track } from './movie.ts';

export interface TrackTiming {
  /** The number of samples. */
  frames: number;
  frameRate: FrameRateFacts | null;
  /** Where the track ends on the movie's clock, seconds: its delay, and its length from the media time it starts at. */
  seconds: number;
}

/** The runs of the decode time table read at once. */
const RUNS_PER_READ = 65_536;

/** Adds the runs of the `stts` table of `track` to `counter`. */
function countTable(reader: VideoReader, track: Mp4Track, counter: FrameRateCounter): void {
  const stts = child(reader, track.head.stbl, 'stts');
  if (stts === null) return;
  const runs = head(reader, stts, 8).getUint32(4);
  if (runs * 8 > stts.end - stts.body - 8) throw damaged('the stts table does not fit its box');
  if (runs > MEDIA_LIMITS.frames) throw damaged('the stts table is too long');
  for (let first = 0; first < runs; first += RUNS_PER_READ) {
    reader.part();
    const many = Math.min(RUNS_PER_READ, runs - first);
    const bytes = reader.slice(stts.body + 8 + first * 8, many * 8);
    const table = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let run = 0; run < many; run++)
      counter.add(table.getUint32(run * 8 + 4), table.getUint32(run * 8));
  }
}

/** The timing of each of `tracks` of `movie`, the fragments walked once for all of them. */
export function movieTimings(
  reader: VideoReader,
  movie: Mp4Movie,
  tracks: readonly Mp4Track[],
): Map<Mp4Track, TrackTiming> {
  const counters = new Map<Mp4Track, FrameRateCounter>();
  for (const track of tracks) {
    const counter = new FrameRateCounter();
    countTable(reader, track, counter);
    counters.set(track, counter);
  }
  if (movie.fragmented) {
    const wanted = tracks.filter((track) => counters.get(track)!.frames === 0);
    // Fragments name a track by its number only: a damaged file that gives two tracks the same
    // number (or none) feeds every one of them, and none is left without.
    const byId = new Map<number, FrameRateCounter[]>();
    for (const track of wanted) {
      const list = byId.get(track.head.id) ?? [];
      list.push(counters.get(track)!);
      byId.set(track.head.id, list);
    }
    if (wanted.length > 0) {
      walkFragments(
        reader,
        movie.moov,
        movie.top,
        [...byId.keys()],
        MEDIA_LIMITS.frames * wanted.length,
        (id, sample) => {
          for (const counter of byId.get(id)!) counter.add(sample.duration);
        },
      );
    }
  }
  const timings = new Map<Mp4Track, TrackTiming>();
  for (const track of tracks) {
    const { head: info } = track;
    const counter = counters.get(track)!;
    // The edit list says how long the track is shown (and the delays it starts with); without one
    // the track lasts as long as its samples.
    const samples = Math.max(0, counter.ticks - info.start) / info.timescale;
    timings.set(track, {
      frames: counter.frames,
      frameRate: counter.result(info.timescale),
      seconds: info.editSeconds ?? info.delay + samples,
    });
  }
  return timings;
}
