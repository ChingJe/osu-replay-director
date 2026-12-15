/**
 * The files the preview's mix worker is handed whole: the song and the samples the plans play
 * (decoded once each, whichever mixing asks), and which of them the worker has already. The
 * sounds read a window at a time are not these (`WorkerWindows`).
 */

import type { MixPlan, MixSound, Pcm } from '../../export/audio/mix-types.ts';
import { decode, sampleUrls } from '../../export/export-audio.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import type { PreviewSound } from './preview-audio.ts';
import { StoryboardMemory } from './storyboard-memory.ts';

/** What `assetsFor` found to hand to the worker. */
interface Assets {
  /** The song; null when there is none; undefined when the worker has it already. */
  readonly music: Pcm | null | undefined;
  readonly samples: [string, Pcm][];
  /** The keys the worker will have once it is handed over (also those that could not be decoded). */
  readonly keys: readonly string[];
}

/** How many files are decoded at once. */
const DECODES_AT_ONCE = 4;

/** `work` over `items`, at most `limit` at a time; the results in the items' order. */
async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const run = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++;
      results[at] = await work(items[at]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export class WorkerAssets {
  private songSent = false;
  /** The samples the worker has, by key. */
  private readonly sent = new Set<string>();
  /** The files being decoded or decoded, by key: a mixing given up leaves its files for the next. */
  private readonly decoded = new Map<string, Promise<Pcm | null>>();
  /** The decoded files of the storyboard's samples, counted against the media memory. */
  private readonly storyboardMemory = new StoryboardMemory();
  private readonly sound: Pick<PreviewSound, 'addAssets'>;
  /** The beatmap's song; null when the set has none. */
  private readonly songUrl: string | null;

  constructor(sound: Pick<PreviewSound, 'addAssets'>, songUrl: string | null) {
    this.sound = sound;
    this.songUrl = songUrl;
  }

  /** The worker forgets the sample `key`: it is handed over again if a plan asks for it. */
  forget(key: string): void {
    this.sent.delete(key);
  }

  /** Lets go of the memory the decoded storyboard samples count (the mix is disposed of). */
  release(): void {
    this.storyboardMemory.release();
  }

  /** `url` decoded, once however often it is asked for (a mixing that is given up leaves it decoded for the next). */
  private decodeOnce(url: string): Promise<Pcm | null> {
    let decoded = this.decoded.get(url);
    if (decoded === undefined) {
      decoded = decode(url);
      this.decoded.set(url, decoded);
    }
    return decoded;
  }

  /**
   * The song (until the worker has it) and the samples the plans use that the worker does not
   * have yet, decoded. Another mixing may hand the same files over while these are decoded (they
   * share the decoded sound), so what comes back goes through `handOver`, which sends only what
   * the worker still lacks at that moment.
   */
  async assetsFor(
    plans: readonly MixPlan[],
    media: ReadonlyMap<string, MixSound>,
  ): Promise<Assets> {
    const wanted = sampleUrls(plans).filter((key) => !this.sent.has(key) && !media.has(key));
    const [music, decoded] = await Promise.all([
      this.songSent || this.songUrl === null
        ? Promise.resolve(this.songSent ? undefined : null)
        : this.decodeOnce(this.songUrl),
      mapLimit(wanted, DECODES_AT_ONCE, (key) => this.decodeOnce(key)),
    ]);
    const samples: [string, Pcm][] = [];
    const storyboard = new Set(
      plans.flatMap((plan) => plan.sounds.filter((cue) => cue.storyboard).map((cue) => cue.sample)),
    );
    wanted.forEach((key, i) => {
      const pcm = decoded[i];
      if (pcm !== null && pcm !== undefined) {
        samples.push([key, pcm]);
        if (storyboard.has(key)) this.storyboardMemory.count(key, pcm);
      }
    });
    // The sounds read a window at a time go to the worker as windows (`fillWindows`), not whole.
    const whole = [...media].filter(
      (entry): entry is [string, Pcm] => !(entry[1] instanceof SparsePcm),
    );
    for (const [key, pcm] of whole) samples.push([key, pcm]);
    // A sample that cannot be decoded is not asked for again.
    return { music, samples, keys: [...wanted, ...whole.map(([key]) => key)] };
  }

  /**
   * Gives the worker what of `assets` it does not have, and counts it as the worker's. It is
   * synchronous from the check to the send: sending moves the sound's buffers to the worker, so
   * a second mixing that decoded the same files must find them sent already, not send them again.
   */
  handOver(assets: Assets): void {
    const music = assets.music !== undefined && !this.songSent ? assets.music : undefined;
    const samples = assets.samples.filter(([key]) => !this.sent.has(key));
    if (music !== undefined || samples.length > 0) this.sound.addAssets(music, samples);
    if (music !== undefined) this.songSent = true;
    for (const key of assets.keys) this.sent.add(key);
  }
}
