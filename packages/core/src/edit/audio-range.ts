/**
 * Cutting an audio schedule to a span of video time: what is outside is left out, what crosses an
 * edge is trimmed (its source position moves with its start), and the span's start becomes time 0.
 */

import type { GainCurve } from './gain-curve.ts';
import type { AudioSchedule, Level, WindDown } from './audio-schedule.ts';

/** A trimmed span shorter than this (ms) is gone. */
const MIN_SPAN_MS = 1e-9;

function shiftLevel(level: Level, by: number): Level {
  if (by === 0) return level;
  return {
    constant: level.constant,
    curves: level.curves.map((curve) =>
      curve.map((point) => ({ at: point.at - by, gain: point.gain })),
    ),
  };
}

/**
 * How far a source at `rate` plays in the `moved` ms after a start: steadily, or, in a wind-down
 * (speed `rate · (1 − t / total)` at `t` ms into it), the integral of that from `elapsed` on.
 */
function advance(rate: number, windDown: WindDown | null, moved: number): number {
  if (windDown === null) return moved * rate;
  const { elapsed, total } = windDown;
  const done = (t: number): number => t - (t * t) / (2 * total);
  return rate * (done(elapsed + moved) - done(elapsed));
}

/**
 * `schedule` cut to the video time `[from, to)`, which starts at 0 in the result. The sounds that
 * start before `from` begin part-way through (their source position advances at their own
 * speed); those that end after `to` are cut off; one-shots after the span are dropped (a whoosh
 * the span cuts into stays, trimmed; a sample that started before it stays, both with `offset`
 * the part gone). The gain curves
 * are kept as they were, shifted. The result's length is `to − from` and its `master` is the
 * given curve (already in the result's time).
 */
export function cutSchedule(
  schedule: Readonly<AudioSchedule>,
  from: number,
  to: number,
  clockRate: number,
  master: GainCurve,
): AudioSchedule {
  /** The trimmed span of a sound at `at` for `duration`: where it now starts, its length, how far its start moved; null when nothing is left. */
  const trim = (at: number, duration: number) => {
    const start = Math.max(at, from);
    const end = Math.min(at + duration, to);
    return end - start > MIN_SPAN_MS ? { start, length: end - start, moved: start - at } : null;
  };
  const result: AudioSchedule = {
    durationMs: to - from,
    master,
    gameplay: [],
    oneShots: [],
    songs: [],
    media: [],
  };
  for (const sound of schedule.gameplay) {
    const span = trim(sound.at, sound.duration);
    if (span === null) continue;
    const { windDown, source } = sound;
    result.gameplay.push({
      ...sound,
      at: span.start - from,
      duration: span.length,
      source: {
        from: source.from + advance(source.rate, windDown, span.moved),
        rate: source.rate,
      },
      windDown:
        windDown === null
          ? null
          : { total: windDown.total, elapsed: windDown.elapsed + span.moved },
      level: shiftLevel(sound.level, from),
      stems: {
        music: shiftLevel(sound.stems.music, from),
        hitsounds: shiftLevel(sound.stems.hitsounds, from),
        effects: shiftLevel(sound.stems.effects, from),
      },
    });
  }
  for (const shot of schedule.oneShots) {
    // A whoosh is trimmed like any sound. A sample plays whole, and its length is not known
    // here: one that started before the span goes on in it, `offset` ms of it already gone (the
    // mixer drops it when the sample has ended by then).
    const span =
      shot.duration > 0
        ? trim(shot.at, shot.duration)
        : shot.at < to
          ? { start: Math.max(shot.at, from), length: 0, moved: Math.max(0, from - shot.at) }
          : null;
    if (span === null) continue;
    result.oneShots.push({
      ...shot,
      at: span.start - from,
      duration: span.length,
      offset: shot.offset + span.moved,
      level: shiftLevel(shot.level, from),
    });
  }
  for (const song of schedule.songs) {
    const span = trim(song.at, song.duration);
    if (span === null) continue;
    const speed = song.speed === 'play' ? clockRate : 1;
    result.songs.push({
      ...song,
      at: span.start - from,
      duration: span.length,
      from: song.from + span.moved * speed,
      level: shiftLevel(song.level, from),
    });
  }
  for (const sound of schedule.media) {
    const span = trim(sound.at, sound.duration);
    if (span === null) continue;
    const silentDuring: { at: number; duration: number }[] = [];
    for (const silent of sound.silentDuring) {
      const part = trim(silent.at, silent.duration);
      if (
        part !== null &&
        part.start < span.start + span.length &&
        part.start + part.length > span.start
      ) {
        silentDuring.push({ at: part.start - from, duration: part.length });
      }
    }
    result.media.push({
      ...sound,
      at: span.start - from,
      duration: span.length,
      inPoint: sound.inPoint + span.moved,
      level: shiftLevel(sound.level, from),
      silentDuring,
    });
  }
  return result;
}
