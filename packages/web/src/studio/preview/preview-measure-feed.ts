/**
 * Gives the mix worker the whole mix to measure its loudness, a stretch at a time: the media
 * windows each stretch reads are decoded, copied to the worker and let go of after it. What the
 * preview does with the answer is `LoudnessTracker`'s.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import type { MixedMedia } from '../../export/audio/media-sources.ts';
import type { MixPlan } from '../../export/audio/mix-types.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import type { MeasureChunk } from './audio-protocol.ts';
import type { PreviewSound } from './preview-audio.ts';

/**
 * About how many windows of media sounds the measure of the whole mix has at a time: the mix is
 * measured a stretch at a time, a stretch being as many whole seconds as read this many windows
 * (at least one second, whatever it reads), and the windows are let go of before the next.
 */
const MEASURE_CHUNK_WINDOWS = 6;

/** The mix is made in blocks of this many ms; a measured stretch is whole blocks. */
const BLOCK_MS = 1000;

/** A stretch of the mix read for the measure: where it ends, and what the worker is given for it. */
interface Stretch {
  /** Video ms. */
  readonly to: number;
  readonly chunk: MeasureChunk;
}

/** What the feed needs of the mix that runs it. */
export interface MeasureFeedHost {
  readonly sound: Pick<PreviewSound, 'measureStart' | 'measureChunk'>;
  /** Whether the measure `id` is still the one the page feeds: not given up, and the mix not disposed of. */
  isFeeding(id: number): boolean;
  /** Runs `work` once the window fills before it are done. */
  inTurn<T>(work: () => Promise<T>): Promise<T>;
  /** Whether the playing sound holds the window `window` of the media sound `key`. */
  holdsWindow(key: string, window: number): boolean;
}

/**
 * The end (video ms) of the stretch of `plan` that is measured next, from `from`: whole blocks
 * of the mix, as many as read about `MEASURE_CHUNK_WINDOWS` windows of media sounds, and at
 * least one.
 */
function chunkEnd(media: MixedMedia, plan: MixPlan, from: number): number {
  const total = plan.durationMs;
  if (media.windowsNeeded(plan, from, total) <= MEASURE_CHUNK_WINDOWS) return total;
  let to = Math.min(total, from + BLOCK_MS);
  while (to < total) {
    const next = Math.min(total, to + BLOCK_MS);
    if (media.windowsNeeded(plan, from, next) > MEASURE_CHUNK_WINDOWS) break;
    to = next;
  }
  return to;
}

/**
 * Gives the worker the measure `id` of `plan` a stretch at a time, from the time the worker says
 * it begins at (a mix like one measured before is measured from where it differs): the windows
 * of the media sounds that the stretch reads are decoded, copied to the worker, which mixes the
 * stretch into its loudness meter and says so; then the page lets the windows go and goes on to
 * the next. The next stretch is read while the worker measures the one before, so that the
 * decoding and the measuring, which take about as long, are not one after the other: the extra
 * memory is the windows of one more stretch and their copies (about `MEASURE_CHUNK_WINDOWS` of
 * each). Ends when the whole mix is measured, the measure is given up (another took its place,
 * or the project changed) or the mix is disposed of; rejects when a window cannot be read.
 */
export async function feedMeasure(
  host: MeasureFeedHost,
  id: number,
  plan: MixPlan,
  media: MixedMedia,
): Promise<void> {
  const total = plan.durationMs;
  /** The windows each sound has on the page for the stretch read last. */
  let held = new Map<string, Set<number>>();
  /** Lets go of the windows of `held` that `keep` does not name and the playing sound does not hold. */
  const release = (keep: ReadonlyMap<string, ReadonlySet<number>>): void => {
    for (const [key, windows] of held) {
      const sound = media.sounds.get(key);
      if (!(sound instanceof SparsePcm)) continue;
      for (const window of windows) {
        if (keep.get(key)?.has(window) !== true && !host.holdsWindow(key, window)) {
          sound.delete(window);
        }
      }
    }
  };
  /** The stretch from `from`: where it ends and what the worker is given for it; null if the measure was given up. */
  const read = async (from: number): Promise<Stretch | null> => {
    if (!host.isFeeding(id)) return null;
    const to = chunkEnd(media, plan, from);
    const read = new Map<string, [number, Float32Array[]][]>();
    const now = new Map<string, Set<number>>();
    await host.inTurn(async () => {
      await media.ready(
        [{ plan, from, to }],
        {
          needed: (key, window, channels) => {
            // The worker gets copies it may own: the page keeps what it decoded.
            const list = read.get(key) ?? [];
            list.push([window, channels.map((channel) => channel.slice())]);
            read.set(key, list);
            now.set(key, (now.get(key) ?? new Set()).add(window));
          },
        },
        false,
      );
      // The stretch before is let go of, but for the windows this one shares with it.
      release(now);
      held = now;
    });
    const sounds = [...media.sounds]
      .filter((entry): entry is [string, SparsePcm] => entry[1] instanceof SparsePcm)
      .map(([key, sound]) => ({
        key,
        sampleRate: sound.sampleRate,
        frames: sound.frames,
        channelCount: sound.channelCount,
        windows: read.get(key) ?? [],
      }));
    const until =
      to >= total ? Number.POSITIVE_INFINITY : Math.round((to * EXPORT_SAMPLE_RATE) / 1000);
    return { to, chunk: { until, sounds } };
  };
  try {
    let stretch = await read(await host.sound.measureStart(id));
    while (stretch !== null) {
      const next: Promise<Stretch | null> | null = stretch.to >= total ? null : read(stretch.to);
      // Its failure is told when it is waited for, not here, while the worker is busy.
      next?.catch(() => undefined);
      if (!(await host.sound.measureChunk(id, stretch.chunk))) return;
      stretch = next === null ? null : await next;
    }
  } finally {
    void host.inTurn(async () => release(new Map()));
  }
}
