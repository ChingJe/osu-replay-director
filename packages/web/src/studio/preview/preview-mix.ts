/**
 * What the studio's preview mixes: the plan of the time line as it is now, cut at the video time
 * to play from (`mixPlanOf` with a range: the same plan the export mixes, from that time on), with
 * the decoded sound the plans refer to handed to the mix worker once. It makes the mixing that the
 * worker is told to begin (`FeedStart`), for a seek, an edit or a loop.
 *
 * The preview's mix is the export's, with one difference: the user's solo applies. The loudness
 * normalisation is one gain over the whole mix: the target minus the loudness of the whole mix.
 * The worker measures the whole mix of the project in the background (`measure`; after an edit,
 * from the first block of the mix that the edit changed), keyed by what
 * the mix sounds like (`mixKey`), so that an edit of the picture, switching the normalisation off
 * and on, or an undo needs no new measure, and a change of the target needs none either: the gain
 * is worked out from the measure at once (the same gain the export of the whole video applies; an
 * export of a part measures that part). Until the whole mix is measured the sound is brought to
 * the target from a guess made of the song alone, and the sound ramps to each new gain.
 */

import type { GameEvent } from '@ord/core';
import { timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PerPlay, PlayFacts } from '@ord/core/edit';
import { mixPlanOf, playSounds } from '../../export/audio/audio-plan.ts';
import type { PlaySounds } from '../../export/audio/audio-plan.ts';
import { mixMediaOf } from '../../export/audio/media-sources.ts';
import { MediaSoundError, closeMedia } from '../../export/audio/media-sources.ts';
import type { MediaDecodeCache, MixedMedia, WindowNeed } from '../../export/audio/media-sources.ts';
import { mixKey, mixSources } from '../../export/audio/mix-key.ts';
import type { MixPlan, MixSound } from '../../export/audio/mix-types.ts';
import { ensureSoundSkins } from '../../export/audio/sound-skins.ts';
import { skinNotLoaded } from '../../library/skin-name.ts';
import { logToApp } from '../../page-log.ts';
import { mediaMemory } from '../../render/media/media-memory.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import { LoudnessCache } from './loudness-cache.ts';
import type { LoudnessMemory } from './loudness-memory.ts';
import { LoudnessStatus } from './loudness-status.ts';
import { LoudnessTracker } from './loudness-tracker.ts';
import type { Claim } from './loudness-tracker.ts';
import type { LoudnessReading } from './loudness-status.ts';
import { frameOfMs } from './mix-feeder.ts';
import { feedMeasure } from './preview-measure-feed.ts';
import type { MeasureFeedHost } from './preview-measure-feed.ts';
import { WorkerWindows } from './worker-windows.ts';
import type { Letting } from './worker-windows.ts';
import { WorkerAssets } from './preview-assets.ts';
import { PREVIEW_RATE } from './preview-stream.ts';
import type { FeedPlan, FeedStart } from './mix-feeder.ts';
import type { PreviewSound } from './preview-audio.ts';

/** How much of the video ahead of the playhead the windows of media sounds are kept sent for, ms. */
const WINDOWS_AHEAD_MS = 30_000;

/** How often the windows ahead are topped up while the preview has a sound, ms. */
const TOP_UP_MS = 1000;

/** A play heard in the mix. */
interface HeardPlay {
  readonly play: PlayParts;
  /** One run of the whole play (`PlaybackSession.events`). */
  readonly events: readonly GameEvent[];
}

/** The plays the sound is of. */
export interface MixPlays {
  readonly plays: PerPlay<HeardPlay>;
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
}

/** The project as the sound reads it now. */
export interface MixProject {
  readonly timeline: Readonly<EditTimeline>;
  readonly facts: PerPlay<Readonly<PlayFacts>>;
  readonly frameMs: number;
  /** `StudioProject.songOffsetMs`. */
  readonly songOffsetMs?: number | undefined;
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
const MIN_LOOP_MS = 100;

/** Whether the time line has a sound of a media file that is heard (on a track that is not muted, in a clip that is not off). */
function hasMediaSounds(timeline: Readonly<EditTimeline>): boolean {
  return timeline.audio.some(
    (track) => !track.muted && track.clips.some((clip) => clip.kind === 'media' && !clip.disabled),
  );
}

/** The most windows of one media sound the worker holds; the least recently needed go first. */
const MAX_HELD_WINDOWS = 40;

export class PreviewMix {
  private readonly sound: PreviewSound;
  private readonly heard: MixPlays;
  private readonly project: () => MixProject;
  private sounds: PerPlay<PlaySounds> | null = null;
  /** The song and samples the worker is handed whole. */
  private readonly workerAssets: WorkerAssets;
  /** What `feedMeasure` asks of this mix. */
  private readonly feedHost: MeasureFeedHost;
  private readonly media: MediaDecodeCache = new Map();
  /**
   * The media sounds the worker has been told of, and the windows it holds of each, by key: within
   * the mix windows' share of the media memory (the worker's copies count in it).
   */
  private readonly workerWindows = new WorkerWindows(MAX_HELD_WINDOWS, () =>
    mediaMemory.budget('mixWindows'),
  );
  /** The media sounds (of any kind) the worker was given: what leaves the project is forgotten. */
  private readonly mediaSent = new Set<string>();
  private readonly stopMemory: () => void;
  /** What the worker was told each of those sounds is like: windows of one that left the mix are still let go of. */
  private readonly sparseInfo = new Map<
    string,
    { sampleRate: number; frames: number; channelCount: number }
  >();
  /**
   * What the windows ahead are topped up for: the files, the plan the sound plays first and the
   * lap it turns back to (each with the video ms its time 0 is).
   */
  private current: {
    media: MixedMedia;
    first: { plan: MixPlan; start: number };
    lap: { plan: MixPlan; start: number } | null;
  } | null = null;
  /** Filling the windows one request at a time: two would trim what the other just read. */
  private filling: Promise<unknown> = Promise.resolve();
  /** The measure the page is feeding (its id), if any. */
  private feeding: number | null = null;
  private topUpTimer: ReturnType<typeof setInterval> | null = null;
  private toppingUp = false;
  private generation = 0;
  /** The digests of the files the plans play from, by URL, read once. */
  private readonly digests = new Map<string, Promise<string>>();

  /** Where what the loudness measure found is kept for the mixer to show. */
  private readonly loudness: LoudnessStatus;
  private readonly tracker: LoudnessTracker;
  private disposed = false;
  /** Tells the user of a sound of a media file that cannot be played. */
  private readonly onProblem: (message: string) => void;
  /** What was told already: each problem once, not every second. */
  private readonly told = new Set<string>();

  constructor(
    sound: PreviewSound,
    heard: MixPlays,
    project: () => MixProject,
    loudness: LoudnessStatus = new LoudnessStatus(),
    memory: LoudnessMemory = {
      cache: new LoudnessCache(),
      provisional: null,
      applied: null,
      keep: () => {},
    },
    onProblem: (message: string) => void = () => {},
  ) {
    this.onProblem = onProblem;
    // A lower limit takes the worker's copies over the new budget away at once.
    this.stopMemory = mediaMemory.onChange(() => {
      void this.inTurn(async () => this.sendLetting(this.workerWindows.trim(), null));
    });
    this.sound = sound;
    this.heard = heard;
    this.workerAssets = new WorkerAssets(sound, heard.songUrl);
    this.feedHost = {
      sound,
      isFeeding: (id) => this.feeding === id && !this.disposed,
      inTurn: (work) => this.inTurn(work),
      holdsWindow: (key, window) => this.workerWindows.holds(key, window),
    };
    this.project = project;
    this.loudness = loudness;
    this.tracker = new LoudnessTracker(
      {
        setGain: (gain, normalizing, mix, measured) =>
          sound.setNormalization(gain, normalizing, mix, measured),
        cancelMeasure: () => {
          this.feeding = null;
          void sound.measure(null, new Map());
        },
        show: (reading) => this.show(reading),
      },
      memory,
      () => this.project().normalize,
      () => {
        const project = this.project();
        return {
          timeline: project.timeline,
          offline: project.offline,
          media: hasMediaSounds(project.timeline),
        };
      },
    );
    sound.onLoudness((result, id) => {
      if (id === this.feeding) this.feeding = null;
      this.tracker.answer(result, id);
    });
    sound.onProgress((fraction) => this.tracker.progress(fraction));
    sound.onEstimate((estimate) => this.tracker.estimate(estimate));
    // A worker that is gone says nothing: the sound plays as it is, and is not waited for.
    sound.onFailure(() => this.tracker.workerLost());
  }

  /**
   * Gives the mix up: the host that made it was replaced, and what is still under way for it must
   * not touch the reading, which belongs to the new one.
   */
  dispose(): void {
    this.disposed = true;
    this.stopMemory();
    if (this.topUpTimer !== null) clearInterval(this.topUpTimer);
    this.topUpTimer = null;
    this.current = null;
    this.tracker.dispose();
    // The files the sounds were read from, and the windows read of them.
    closeMedia(this.media);
    this.workerAssets.release();
  }

  /**
   * Hands the worker the windows of the media sounds that the cues of `plan` play between plan
   * times `from` and `to` (the ones it has already are not sent again) and tells it which the
   * page let go of.
   */
  private fillWindows(media: MixedMedia, needs: readonly WindowNeed[]): Promise<void> {
    return this.inTurn(() => this.fill(media, needs));
  }

  /** Runs `work` once the fills before it are done: two at once would trim what the other just read. */
  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const run = this.filling.then(work);
    this.filling = run.catch(() => undefined);
    return run;
  }

  private async fill(media: MixedMedia, needs: readonly WindowNeed[]): Promise<void> {
    const added = new Map<string, [number, Float32Array[]][]>();
    const dropped = new Map<string, number[]>();
    this.workerWindows.beginRound();
    try {
      await media.ready(
        needs,
        {
          needed: (key, window, channels) => {
            // Kept in the order the windows were last needed: the oldest go first when the worker holds too many.
            const bytes = channels.reduce((sum, channel) => sum + channel.byteLength, 0);
            if (!this.workerWindows.need(key, window, bytes)) return;
            // The page keeps the arrays it decoded: the worker gets copies it may own.
            const list = added.get(key) ?? [];
            list.push([window, channels.map((channel) => channel.slice())]);
            added.set(key, list);
          },
          dropped: (key, window) => {
            this.workerWindows.lost(key, window);
            dropped.set(key, [...(dropped.get(key) ?? []), window]);
          },
        },
        true,
      );
    } finally {
      // Also when a window could not be read: the book has been changed as far as the reading got,
      // so the worker is told as far as that too, or the page would count as sent what it never got.
      this.sendLetting(this.workerWindows.trim(), media, added, dropped);
    }
  }

  /**
   * Sends the worker what `fill` collected, and with it the windows beyond its limits (`letting`)
   * as dropped: the worker holds exactly what it is told to, so that the page never counts as
   * sent a window the worker no longer has.
   */
  private sendLetting(
    letting: Letting,
    media: MixedMedia | null,
    added: Map<string, [number, Float32Array[]][]> = new Map(),
    dropped: Map<string, number[]> = new Map(),
  ): void {
    for (const [key, windows] of letting) {
      for (const window of windows) {
        // A window added in this same fill and dropped again was never needed to be sent.
        const list = added.get(key);
        const at = list?.findIndex(([number]) => number === window) ?? -1;
        if (list !== undefined && at >= 0) list.splice(at, 1);
        else dropped.set(key, [...(dropped.get(key) ?? []), window]);
      }
    }
    for (const key of new Set([...added.keys(), ...dropped.keys()])) {
      const sound = media?.sounds.get(key);
      const info =
        sound instanceof SparsePcm
          ? { sampleRate: sound.sampleRate, frames: sound.frames, channelCount: sound.channelCount }
          : this.sparseInfo.get(key);
      if (info === undefined) continue;
      this.sound.addWindows(key, info, added.get(key) ?? [], dropped.get(key) ?? []);
    }
  }

  /**
   * Has the worker forget the media sounds it was given that `present` (the media the project
   * plays now) no longer has, with the windows it holds of them; they are sent again if the
   * media comes back.
   */
  private forgetGone(present: ReadonlyMap<string, MixSound>): void {
    for (const key of present.keys()) this.mediaSent.add(key);
    for (const key of [...this.mediaSent]) {
      if (present.has(key)) continue;
      this.mediaSent.delete(key);
      this.workerWindows.forget(key);
      this.sparseInfo.delete(key);
      this.workerAssets.forget(key);
      this.sound.forgetSound(key);
    }
  }

  /** Tells the worker of the media sounds that are read a window at a time (once each). */
  private announceSparse(sounds: ReadonlyMap<string, MixSound>): void {
    for (const [key, sound] of sounds) {
      if (!(sound instanceof SparsePcm) || this.workerWindows.knows(key)) continue;
      this.workerWindows.announce(key);
      const info = {
        sampleRate: sound.sampleRate,
        frames: sound.frames,
        channelCount: sound.channelCount,
      };
      this.sparseInfo.set(key, info);
      this.sound.addWindows(key, info, [], []);
    }
  }

  /** Sends the windows a little ahead of where the sound is now, while it plays. */
  private async topUp(): Promise<void> {
    const current = this.current;
    if (current === null || this.disposed || this.toppingUp) return;
    const at = this.sound.videoMs();
    if (at === null) return;
    this.toppingUp = true;
    try {
      const { first, lap } = current;
      // Where the sound is in the plan it plays, which after a loop turns is the lap's; and the
      // lap's start, which it comes back to. None of these is let go of for another's sake.
      const needs: WindowNeed[] = [
        { plan: first.plan, from: at - first.start, to: at - first.start + WINDOWS_AHEAD_MS },
      ];
      if (lap !== null) {
        needs.push(
          { plan: lap.plan, from: at - lap.start, to: at - lap.start + WINDOWS_AHEAD_MS },
          { plan: lap.plan, from: 0, to: WINDOWS_AHEAD_MS },
        );
      }
      await this.fillWindows(current.media, needs);
    } catch (error) {
      if (this.disposed) return;
      console.warn('The preview could not read ahead in a media file:', error);
      if (error instanceof MediaSoundError) this.tell(error.message);
    } finally {
      this.toppingUp = false;
    }
  }

  /** Tells the user `message`, once. */
  private tell(message: string): void {
    if (this.disposed || this.told.has(message)) return;
    this.told.add(message);
    this.onProblem(message);
  }

  private show(reading: LoudnessReading): void {
    if (!this.disposed) this.loudness.set(reading);
  }

  /** The loudness normalisation's gain the sound was last told (1: none). */
  get gain(): number {
    return this.tracker.gain;
  }

  /** Whether the gain the sound is played with is known (see `LoudnessTracker.gainKnown`). */
  get gainKnown(): boolean {
    return this.tracker.gainKnown;
  }

  /**
   * Takes the loudness target up now: the sound is brought to it from the measure of the mix (or,
   * until there is one, from the guess made of the song), and the mixer shows the gain. Not a
   * measure: a new target needs none.
   */
  targetChanged(): void {
    this.tracker.targetChanged();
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
      this.tracker.stop();
      return;
    }
    const mine = this.tracker.claim(project);
    if (mine === null) return;
    try {
      const sounds = await this.soundsOf(project.timeline);
      const media = await mixMediaOf({ timeline: project.timeline }, project.offline, this.media);
      // A newer measure came while the sound files were decoded: it measures the project now.
      if (!this.tracker.isLatest(mine)) return;
      await this.measureWhole(mine, project, sounds, media);
    } catch (error) {
      this.tracker.failed(mine);
      throw error;
    }
  }

  /**
   * The sounds of each play, worked out once, with the samples of every skin its game sound clips
   * chose. A skin that cannot be loaded is told once, and its clips play the play's own.
   */
  private async soundsOf(timeline: Readonly<EditTimeline>): Promise<PerPlay<PlaySounds>> {
    this.sounds ??= this.heard.plays.map(({ play, events }) => playSounds(play, events));
    await ensureSoundSkins(this.sounds, timeline, (_play, skinId, error) => {
      logToApp('warn', `The skin ${skinId} of the game sound could not be loaded.`, error);
      this.tell(skinNotLoaded(skinId, 'its game sound plays in another skin'));
    });
    return this.sounds;
  }

  /** Measures the project again, though it was measured for what it is now ("Analyze now"). */
  analyze(): Promise<void> {
    this.tracker.analyze();
    return this.refreshLoudness();
  }

  /** The mixing of the plan from video `ms` on (looping when `loop` is given and the start is inside it), handed to the worker. */
  async begin(ms: number, mode: FeedStart['mode'], loop: MixLoop | null): Promise<void> {
    try {
      await this.mixFrom(ms, mode, loop);
    } catch (error) {
      // A mix that was given up has closed the files its reads were still in.
      if (!this.disposed) throw error;
    }
  }

  private async mixFrom(ms: number, mode: FeedStart['mode'], loop: MixLoop | null): Promise<void> {
    const gen = ++this.generation;
    // The windows ahead are topped up for the mixing that is made now, not the one it replaces.
    this.current = null;
    const project = this.project();
    const mix = this.tracker.mixOf(project);
    // An edit mixed again from a point at or after the loop's end is mixed from just before it,
    // so the loop goes on (the sound turns at its end as it did).
    const startAt =
      mode === 'splice' && loop !== null && ms >= loop.out
        ? Math.max(loop.in, loop.out - project.frameMs)
        : ms;
    const total = timelineEnd(project.timeline);
    const sounds = await this.soundsOf(project.timeline);
    const media = await mixMediaOf({ timeline: project.timeline }, project.offline, this.media);
    if (gen !== this.generation || this.disposed) return;
    for (const problem of media.problems) this.tell(problem);
    const planFrom = (start: number): FeedPlan | null => {
      // On the sound's own frame grid, so that the plan's time 0 is a whole sample of the video.
      const fromFrame = frameOfMs(Math.max(0, start));
      const from = (fromFrame * 1000) / PREVIEW_RATE;
      // A cut that starts at the end has nothing to say.
      if (!(from < total)) return null;
      const plan = mixPlanOf({
        timeline: project.timeline,
        facts: project.facts,
        frameMs: project.frameMs,
        offline: project.offline,
        sounds,
        media,
        songOffsetMs: project.songOffsetMs,
        solo: { preview: true, tracks: project.solo },
        // A cut in the middle has no fade of its own: the stream ramps where the sound joins.
        range: from > 0 ? { start: from, end: total } : null,
      });
      return { plan, fromFrame };
    };
    // The span is on the frame grid of the sound, so that the plan's time 0 is a whole sample.
    const first = planFrom(startAt);
    const turn =
      loop !== null && startAt < loop.out && loop.out - loop.in >= MIN_LOOP_MS ? loop : null;
    const lap = turn === null ? null : planFrom(turn.in);
    const assets = await this.workerAssets.assetsFor(
      [first, lap].flatMap((entry) => (entry === null ? [] : [entry.plan])),
      media.sounds,
    );
    if (gen !== this.generation || this.disposed) return;
    this.workerAssets.handOver(assets);
    this.announceSparse(media.sounds);
    // Sounds whose media left the project are forgotten, in turn with the fills that may name them.
    await this.inTurn(async () => this.forgetGone(media.sounds));
    if (gen !== this.generation || this.disposed) return;
    // The windows the sound plays first, then the lap's (a loop turns back to its start).
    const startOf = (entry: FeedPlan): number => (entry.fromFrame * 1000) / PREVIEW_RATE;
    try {
      await this.fillWindows(
        media,
        [first, lap].flatMap((entry) =>
          entry === null ? [] : [{ plan: entry.plan, from: 0, to: WINDOWS_AHEAD_MS }],
        ),
      );
    } catch (error) {
      // A sound that cannot be read plays as silence, and the user is told; the rest plays.
      if (!(error instanceof MediaSoundError)) throw error;
      this.tell(error.message);
    }
    if (gen !== this.generation || this.disposed) return;
    this.current =
      first === null
        ? null
        : {
            media,
            first: { plan: first.plan, start: startOf(first) },
            lap: lap === null ? null : { plan: lap.plan, start: startOf(lap) },
          };
    this.topUpTimer ??= setInterval(() => void this.topUp(), TOP_UP_MS);
    this.measure(project, sounds, media).catch((error: unknown) => {
      // A mix that was given up has closed the files this read.
      if (this.disposed) return;
      // The sound plays, as loud as the mix is.
      console.error('The preview could not measure the loudness:', error);
      if (error instanceof MediaSoundError) this.tell(error.message);
    });
    if (first === null) return;
    this.sound.begin({
      gen,
      mix,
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
   * last measured for. Until it is known the sound is brought to the target from the guess made
   * of the song; a measure that a newer mixing came before is not applied (the newer one measures
   * again).
   */
  private async measure(
    project: MixProject,
    sounds: PerPlay<PlaySounds>,
    media: MixedMedia,
  ): Promise<void> {
    if (project.normalize === null) return;
    const mine = this.tracker.claim(project);
    if (mine === null) return;
    try {
      await this.measureWhole(mine, project, sounds, media);
    } catch (error) {
      // If it fails, the same project is measured again by the next mixing.
      this.tracker.failed(mine);
      throw error;
    }
  }

  private async measureWhole(
    mine: Claim,
    project: MixProject,
    sounds: PerPlay<PlaySounds>,
    media: MixedMedia,
  ): Promise<void> {
    if (project.normalize === null) return;
    // The export's plan: the whole video, no solo.
    const plan = mixPlanOf({
      timeline: project.timeline,
      facts: project.facts,
      frameMs: project.frameMs,
      offline: project.offline,
      sounds,
      media,
      songOffsetMs: project.songOffsetMs,
      solo: { preview: false, tracks: new Set() },
      range: null,
    });
    // The song and the samples are named by URL in the plan: what is under the URLs is in the key.
    const sources = await mixSources(plan, this.heard.songUrl, this.digests);
    const key = await mixKey(plan, sources);
    // Only the tracker knows whether this mix is measured, being measured or still wanted.
    if (this.tracker.keyed(mine, key) !== 'send') return;
    const assets = await this.workerAssets.assetsFor([plan], media.sounds);
    // The mix was given up, or another one took its place, while the files were decoded.
    if (!this.tracker.wanted(key)) return;
    this.workerAssets.handOver(assets);
    this.announceSparse(media.sounds);
    // The worker mixes and measures the plan as the page gives it the windows, a stretch at a time.
    const id = this.sound.measure(plan, sources);
    this.feeding = id;
    this.tracker.sent(key, id);
    void feedMeasure(this.feedHost, id, plan, media).catch((error: unknown) => {
      // Disposing of the mix closes the files under reads still in flight, so they reject.
      if (!this.feedHost.isFeeding(id)) return;
      console.error('The preview could not measure the loudness:', error);
      if (error instanceof MediaSoundError) this.tell(error.message);
      // Given up: the same project is measured again by the next mixing.
      this.feeding = null;
      this.sound.measure(null, new Map());
      this.tracker.answer(null, id);
      this.tracker.failed(mine);
    });
  }
}
