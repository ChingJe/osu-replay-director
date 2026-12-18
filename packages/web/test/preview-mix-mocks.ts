/**
 * The modules `PreviewMix` reads its sounds through, replaced for the tests of the preview mix:
 * what they hold lives in `decoding` and `bytes`, which a test sets and `reset` clears. Each
 * test file registers them with `vi.mock(path, async () => (await import(...)).xModule)`.
 */
import { SparsePcm } from '../src/render/media/sparse-pcm.ts';
import type { Pcm } from '../src/export/audio/mix-types.ts';

export const decoding = {
  waiting: new Map<string, (pcm: Pcm | null) => void>(),
  asked: [] as string[],
  /** The samples the plans of a range and of the whole video use. */
  plans: { range: ['hit'], whole: ['hit'] },
  /** What the mix sounds like (the plans differ when it does). */
  tag: 'a',
  /** Whether the plan of the whole video cannot be made. */
  failWhole: false,
  /** How many times the sound files of the clips were asked for. */
  mediaCalls: 0,
  /** What each call of the media decoder waits for, in turn (none: it answers at once). */
  mediaWaits: [] as Promise<void>[],
  /** A media sound read by windows, when the test wants one: the windows its `ready` says are needed, by number. */
  sparse: null as {
    key: string;
    needed: number[];
    /** The windows read between two video times, when they depend on them (a window a second, say). */
    at?: (from: number, to: number) => number[];
    /** The sound the media decoder made last: the windows the page holds of it. */
    sound?: SparsePcm;
    /** `ready` fails with a sound error after this many windows were said to be needed. */
    failAfter?: number;
    /** Windows `ready` says the page let go of, after those needed. */
    drops?: number[];
  } | null,
  /** The length of the plans, video ms. */
  durationMs: 1000,
  /** How many times `ready` was called, counted before it waits for `readGate`. */
  readsBegun: 0,
  /** What `ready` was asked for: the plans (by the video time they start at), and whether it may let go of windows. */
  readyCalls: [] as { starts: number[]; froms: number[]; trim: boolean | undefined }[],
  /** Where the sound is, video ms. */
  at: 0,
  /** How many times the media files were let go of. */
  closed: 0,
  /** What the media decoder says keeps a file's sound from playing, and the error a window read fails with, if any. */
  problems: [] as string[],
  readFails: null as string | null,
  /** What `ready` waits for before it reads (it rejects, or goes on, as the test settles it). */
  readGate: null as Promise<void> | null,
  /** What the working out of a mix's key waits for before it answers. */
  keyGate: null as Promise<void> | null,
  SoundError: class extends Error {},
};

/** What the files under the URLs hold now (a file with no entry cannot be read). */
export const bytes = { files: new Map<string, string>() };
// The key of a mix is a hash computed on another thread; here it is the plan and the bytes
// themselves, worked out in microtasks, so that the tests wait for what the mix does and for nothing else.
// (The hash and the digests are tested on their own, in `mix-key.test.ts`.)
export const mixKeyModule = {
  mixSources: async (plan: { sounds: { sample: string }[] }, songUrl: string | null) => {
    await decoding.keyGate;
    const sources = new Map<string, string>();
    if (songUrl !== null) sources.set('song', bytes.files.get(songUrl) ?? 'unreadable');
    for (const { sample } of plan.sounds)
      sources.set(sample, bytes.files.get(sample) ?? 'unreadable');
    return sources;
  },
  mixKey: async (plan: unknown, sources: ReadonlyMap<string, string> = new Map()) =>
    JSON.stringify([plan, [...sources]]),
};

export const exportAudioModule = {
  decode: (url: string) =>
    new Promise<Pcm | null>((resolve) => {
      decoding.asked.push(url);
      decoding.waiting.set(url, resolve);
    }),
  sampleUrls: (plans: { sounds: { sample: string }[] }[]) => [
    ...new Set(plans.flatMap((plan) => plan.sounds.map((sound) => sound.sample))),
  ],
};
export const audioPlanModule = {
  playSounds: () => ({ ensureSkins: async () => undefined }),
  mixPlanOf: (input: { range: { start: number } | null; timeline: unknown }) => {
    if (input.range === null && decoding.failWhole) throw new Error('no plan');
    return {
      tag: decoding.tag,
      durationMs: decoding.durationMs,
      music: [],
      sounds: (input.range === null ? decoding.plans.whole : decoding.plans.range).map(
        (sample) => ({ at: 0, sample, level: { constant: 1, curves: [] } }),
      ),
      media: [],
      start: input.range?.start ?? 0,
    };
  },
};
export const mediaSourcesModule = {
  mixMediaOf: async () => {
    decoding.mediaCalls++;
    await decoding.mediaWaits.shift();
    const sparse = decoding.sparse;
    const sound = new SparsePcm(48_000, 1_000_000, 1);
    if (sparse !== null) sparse.sound = sound;
    return {
      files: new Map(),
      sounds: sparse === null ? new Map() : new Map([[sparse.key, sound]]),
      problems: decoding.problems,
      ready: async (
        needs: { plan: { start: number }; from: number; to: number }[],
        listener?: {
          needed?: (key: string, window: number, channels: readonly Float32Array[]) => void;
          dropped?: (key: string, window: number) => void;
        },
        trim?: boolean,
      ) => {
        decoding.readsBegun++;
        await decoding.readGate;
        if (decoding.readFails !== null) throw new decoding.SoundError(decoding.readFails);
        decoding.readyCalls.push({
          starts: needs.map((need) => need.plan.start),
          froms: needs.map((need) => need.from),
          trim,
        });
        const windows = sparse?.at
          ? [...new Set(needs.flatMap((need) => sparse.at!(need.from, need.to)))]
          : (sparse?.needed ?? []);
        let told = 0;
        for (const window of windows) {
          if (sparse?.failAfter !== undefined && told++ >= sparse.failAfter) {
            throw new decoding.SoundError('window unreadable');
          }
          if (!sound.has(window)) sound.set(window, [new Float32Array(4).fill(window + 1)]);
          listener?.needed?.(sparse!.key, window, sound.get(window)!);
        }
        for (const window of sparse?.drops ?? []) listener?.dropped?.(sparse!.key, window);
      },
      windowsNeeded: (_plan: unknown, from: number, to: number) =>
        sparse?.at?.(from, to).length ?? sparse?.needed.length ?? 0,
    };
  },
  closeMedia: () => {
    decoding.closed++;
  },
  MediaSoundError: decoding.SoundError,
};
