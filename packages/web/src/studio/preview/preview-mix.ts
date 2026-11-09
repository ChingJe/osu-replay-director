/**
 * What the studio's preview mixes: the plan of the time line as it is now, cut at the video time
 * to play from (`mixPlanOf` with a range: the same plan the export mixes, from that time on), with
 * the decoded sound the plans refer to handed to the mix worker once. It makes the mixing that the
 * worker is told to begin (`FeedStart`), for a seek, an edit or a loop.
 *
 * The preview's mix is the export's, with one difference: the user's solo applies. The loudness
 * normalisation is one gain over the whole mix, so the worker measures the whole mix of the
 * project in the background (`measure`) and the sound is multiplied by the gain once it is known:
 * the same gain the export of the whole video applies (an export of a part measures that part).
 */

import type { AssetRef, GameEvent, VideoLayout } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { mixPlanOf, playSounds } from '../../export/audio/audio-plan.ts';
import type { PlaySounds } from '../../export/audio/audio-plan.ts';
import { mixMediaOf } from '../../export/audio/media-sources.ts';
import type { MediaDecodeCache, MixedMedia } from '../../export/audio/media-sources.ts';
import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import { decode, sampleUrls } from '../../export/export-audio.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import { LoudnessStatus, readingOf } from './loudness-status.ts';
import type { LoudnessReading } from './loudness-status.ts';
import { frameOfMs } from './mix-feeder.ts';
import { PREVIEW_RATE } from './preview-stream.ts';
import type { FeedPlan, FeedStart } from './mix-feeder.ts';
import type { PreviewSound } from './preview-audio.ts';

/** The play the sound is of. */
export interface MixPlay {
  readonly play: PlayParts;
  /** One run of the whole play (`PlaybackSession.events`). */
  readonly events: readonly GameEvent[];
  readonly look: { readonly ignoreBeatmapHitsounds: boolean };
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
}

/** The project as the sound reads it now. */
export interface MixProject {
  readonly timeline: Readonly<EditTimeline>;
  readonly facts: Readonly<PlayFacts>;
  readonly layout: Readonly<VideoLayout>;
  readonly assets: readonly AssetRef[];
  readonly frameMs: number;
  /** The hashes of the files the library lacks. */
  readonly offline: ReadonlySet<string>;
  /** The audio tracks soloed in the timeline. */
  readonly solo: ReadonlySet<string>;
  /** The loudness the export normalises to (LUFS); null when it does not normalise. */
  readonly normalize: number | null;
}

/** A loop of the video, ms. */
export interface MixLoop {
  readonly in: number;
  readonly out: number;
}

/** The shortest loop the sound loops: under this the turns would be most of it. */
export const MIN_LOOP_MS = 100;

export class PreviewMix {
  private readonly sound: PreviewSound;
  private readonly play: MixPlay;
  private readonly project: () => MixProject;
  private sounds: PlaySounds | null = null;
  private songSent = false;
  /** The samples the worker has, by key. */
  private readonly sent = new Set<string>();
  private readonly media: MediaDecodeCache = new Map();
  private generation = 0;
  /** What the loudness was last measured for (see `measureLoudness`), to measure it again only when it changed. */
  private measured: { timeline: unknown; layout: unknown; key: string } | null = null;
  /** The files being decoded or decoded, by key: a mixing given up leaves its files for the next. */
  private readonly decoded = new Map<string, Promise<Pcm | null>>();

  /** Where what the loudness measure found is kept for the mixer to show. */
  private readonly loudness: LoudnessStatus;
  private disposed = false;

  constructor(
    sound: PreviewSound,
    play: MixPlay,
    project: () => MixProject,
    loudness: LoudnessStatus = new LoudnessStatus(),
  ) {
    this.sound = sound;
    this.play = play;
    this.project = project;
    this.loudness = loudness;
    sound.onLoudness((result) => this.show(readingOf(result)));
  }

  /**
   * Gives the mix up: the host that made it was replaced, and what is still under way for it must
   * not touch the reading, which belongs to the new one.
   */
  dispose(): void {
    this.disposed = true;
  }

  private show(reading: LoudnessReading): void {
    if (!this.disposed) this.loudness.set(reading);
  }

  /**
   * Measures the loudness of the project as it is now, when it was not measured for it: the
   * mixer shows it without the video playing (a mixing measures it too).
   */
  async refreshLoudness(): Promise<void> {
    if (this.disposed) return;
    const project = this.project();
    // Not normalised: nothing is measured, so the sound files of the clips are not decoded for it.
    if (project.normalize === null) {
      this.stopMeasuring(project);
      return;
    }
    const mine = this.claim(project);
    if (mine === null) return;
    await this.guarded(mine, async () => {
      const sounds = this.soundsOf();
      const media = await mixMediaOf(
        { timeline: project.timeline, look: { layout: project.layout, assets: project.assets } },
        project.offline,
        this.media,
      );
      // A newer measure came while the sound files were decoded: it measures the project now.
      if (this.measured !== mine || this.disposed) return;
      await this.measureWhole(mine, project, sounds, media);
    });
  }

  /** The play's sounds, worked out once. */
  private soundsOf(): PlaySounds {
    this.sounds ??= playSounds(this.play.play, this.play.events, this.play.look);
    return this.sounds;
  }

  /** Measures the project again, though it was measured for what it is now ("Analyze now"). */
  analyze(): Promise<void> {
    this.measured = null;
    return this.refreshLoudness();
  }

  /** The mixing of the plan from video `ms` on (looping when `loop` is given and the start is inside it), handed to the worker. */
  async begin(ms: number, mode: FeedStart['mode'], loop: MixLoop | null): Promise<void> {
    const gen = ++this.generation;
    const project = this.project();
    // An edit mixed again from a point at or after the loop's end is mixed from just before it,
    // so the loop goes on (the sound turns at its end as it did).
    const startAt =
      mode === 'splice' && loop !== null && ms >= loop.out
        ? Math.max(loop.in, loop.out - project.frameMs)
        : ms;
    const total = timelineEnd(project.timeline);
    const sounds = this.soundsOf();
    const media = await mixMediaOf(
      { timeline: project.timeline, look: { layout: project.layout, assets: project.assets } },
      project.offline,
      this.media,
    );
    if (gen !== this.generation || this.disposed) return;
    const planFrom = (start: number): FeedPlan | null => {
      // On the sound's own frame grid, so that the plan's time 0 is a whole sample of the video.
      const fromFrame = frameOfMs(Math.max(0, start));
      const from = (fromFrame * 1000) / PREVIEW_RATE;
      // A cut that starts at the end has nothing to say.
      if (!(from < total)) return null;
      const plan = mixPlanOf({
        timeline: project.timeline,
        facts: project.facts,
        layout: project.layout,
        assets: project.assets,
        frameMs: project.frameMs,
        offline: project.offline,
        sounds,
        media,
        solo: { preview: true, tracks: project.solo },
        // A cut in the middle has no fade of its own: the stream ramps where the sound joins.
        range: from > 0 ? { start: from, end: total, fadeMs: 0 } : null,
      });
      return { plan, fromFrame };
    };
    // The span is on the frame grid of the sound, so that the plan's time 0 is a whole sample.
    const first = planFrom(startAt);
    const turn =
      loop !== null && startAt < loop.out && loop.out - loop.in >= MIN_LOOP_MS ? loop : null;
    const lap = turn === null ? null : planFrom(turn.in);
    const assets = await this.assetsFor(
      [first, lap].flatMap((entry) => (entry === null ? [] : [entry.plan])),
      media.sounds,
    );
    if (gen !== this.generation || this.disposed) return;
    this.handOver(assets);
    this.measure(project, sounds, media).catch((error: unknown) => {
      // The sound plays, as loud as the mix is.
      console.error('The preview could not measure the loudness:', error);
    });
    if (first === null) return;
    this.sound.begin({
      gen,
      mode,
      first,
      loop:
        turn === null || lap === null
          ? null
          : { inFrame: frameOfMs(turn.in), outFrame: frameOfMs(turn.out), plan: lap },
    });
  }

  /**
   * Has the loudness of the whole mix measured and applied, when the project is not the one it was
   * last measured for. Until it is known the sound is not normalised; a measure that a newer
   * mixing came before is not applied (the newer one measures again).
   */
  private async measure(project: MixProject, sounds: PlaySounds, media: MixedMedia): Promise<void> {
    const mine = this.claim(project);
    if (mine === null) return;
    await this.guarded(mine, () => this.measureWhole(mine, project, sounds, media));
  }

  /** Runs `work` for the measure `mine`; if it fails, the same project is measured again by the next mixing. */
  private async guarded(mine: object, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (this.measured === mine) {
        this.measured = null;
        this.show({ state: 'failed' });
      }
      throw error;
    }
  }

  /**
   * Takes the measure of `project` on, unless the loudness was measured for it already; null then.
   * What it returns says which measure is the latest (`this.measured`).
   */
  private claim(project: MixProject): { timeline: unknown; layout: unknown; key: string } | null {
    const key = JSON.stringify([project.normalize, [...project.offline]]);
    const last = this.measured;
    if (
      last !== null &&
      last.timeline === project.timeline &&
      last.layout === project.layout &&
      last.key === key
    ) {
      return null;
    }
    const mine = { timeline: project.timeline, layout: project.layout, key };
    this.measured = mine;
    this.show({ state: project.normalize === null ? 'none' : 'measuring' });
    return mine;
  }

  /** The mix is not normalised: nothing is measured, and the worker is told to stop measuring. */
  private stopMeasuring(project: MixProject): void {
    if (this.claim(project) !== null) this.sound.measure(null, null);
  }

  private async measureWhole(
    mine: object,
    project: MixProject,
    sounds: PlaySounds,
    media: MixedMedia,
  ): Promise<void> {
    if (project.normalize === null) {
      this.sound.measure(null, null);
      return;
    }
    // The export's plan: the whole video, no solo.
    const plan = mixPlanOf({
      timeline: project.timeline,
      facts: project.facts,
      layout: project.layout,
      assets: project.assets,
      frameMs: project.frameMs,
      offline: project.offline,
      sounds,
      media,
      solo: { preview: false, tracks: new Set() },
      range: null,
    });
    const assets = await this.assetsFor([plan], media.sounds);
    // The mix was given up while the files were decoded: its worker is gone.
    if (this.measured !== mine || this.disposed) return;
    this.handOver(assets);
    this.sound.measure(plan, project.normalize);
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
  private async assetsFor(
    plans: readonly MixPlan[],
    media: ReadonlyMap<string, Pcm>,
  ): Promise<Assets> {
    const wanted = sampleUrls(plans).filter((key) => !this.sent.has(key) && !media.has(key));
    const [music, decoded] = await Promise.all([
      this.songSent || this.play.songUrl === null
        ? Promise.resolve(this.songSent ? undefined : null)
        : this.decodeOnce(this.play.songUrl),
      mapLimit(wanted, DECODES_AT_ONCE, (key) => this.decodeOnce(key)),
    ]);
    const samples: [string, Pcm][] = [];
    wanted.forEach((key, i) => {
      const pcm = decoded[i];
      if (pcm !== null && pcm !== undefined) samples.push([key, pcm]);
    });
    for (const [key, pcm] of media) samples.push([key, pcm]);
    // A sample that cannot be decoded is not asked for again.
    return { music, samples, keys: [...wanted, ...media.keys()] };
  }

  /**
   * Gives the worker what of `assets` it does not have, and counts it as the worker's. It is
   * synchronous from the check to the send: sending moves the sound's buffers to the worker, so
   * a second mixing that decoded the same files must find them sent already, not send them again.
   */
  private handOver(assets: Assets): void {
    const music = assets.music !== undefined && !this.songSent ? assets.music : undefined;
    const samples = assets.samples.filter(([key]) => !this.sent.has(key));
    if (music !== undefined || samples.length > 0) this.sound.addAssets(music, samples);
    if (music !== undefined) this.songSent = true;
    for (const key of assets.keys) this.sent.add(key);
  }
}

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
