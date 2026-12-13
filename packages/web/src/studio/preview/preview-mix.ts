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
import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { gameSoundSkinIds, timelineEnd } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { mixPlanOf, playSounds } from '../../export/audio/audio-plan.ts';
import type { PlaySounds } from '../../export/audio/audio-plan.ts';
import { mixMediaOf } from '../../export/audio/media-sources.ts';
import { MediaSoundError, closeMedia } from '../../export/audio/media-sources.ts';
import type { MediaDecodeCache, MixedMedia, WindowNeed } from '../../export/audio/media-sources.ts';
import { mixKey, mixSources } from '../../export/audio/mix-key.ts';
import type { MixPlan, MixSound, Pcm } from '../../export/audio/mix-types.ts';
import { decode, sampleUrls } from '../../export/export-audio.ts';
import { loadSoundSkin } from '../../playback/load.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { mediaMemory } from '../../render/media/media-memory.ts';
import { StoryboardMemory } from './storyboard-memory.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { MeasureChunk } from './audio-protocol.ts';
import { LoudnessCache } from './loudness-cache.ts';
import type { LoudnessMemory } from './loudness-memory.ts';
import { LoudnessStatus } from './loudness-status.ts';
import { LoudnessTracker } from './loudness-tracker.ts';
import type { Claim } from './loudness-tracker.ts';
import type { LoudnessReading } from './loudness-status.ts';
import { frameOfMs } from './mix-feeder.ts';
import { WorkerWindows } from './worker-windows.ts';
import type { Letting } from './worker-windows.ts';
import { PREVIEW_RATE } from './preview-stream.ts';
import type { FeedPlan, FeedStart } from './mix-feeder.ts';
import type { PreviewSound } from './preview-audio.ts';

/** How much of the video ahead of the playhead the windows of media sounds are kept sent for, ms. */
const WINDOWS_AHEAD_MS = 30_000;

/** How often the windows ahead are topped up while the preview has a sound, ms. */
const TOP_UP_MS = 1000;

/**
 * About how many windows of media sounds the measure of the whole mix has at a time: the mix is
 * measured a stretch at a time, a stretch being as many whole seconds as read this many windows
 * (at least one second, whatever it reads), and the windows are let go of before the next.
 */
const MEASURE_CHUNK_WINDOWS = 6;

/** The mix is made in blocks of this many ms; a measured stretch is whole blocks. */
const BLOCK_MS = 1000;

/** The play the sound is of. */
export interface MixPlay {
  readonly play: PlayParts;
  /** One run of the whole play (`PlaybackSession.events`). */
  readonly events: readonly GameEvent[];
  /** The beatmap's song; null when the set has none. */
  readonly songUrl: string | null;
}

/** The project as the sound reads it now. */
export interface MixProject {
  readonly timeline: Readonly<EditTimeline>;
  readonly facts: Readonly<PlayFacts>;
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
  private readonly play: MixPlay;
  private readonly project: () => MixProject;
  private sounds: PlaySounds | null = null;
  private songSent = false;
  /** The samples the worker has, by key. */
  private readonly sent = new Set<string>();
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
  /** The files being decoded or decoded, by key: a mixing given up leaves its files for the next. */
  private readonly decoded = new Map<string, Promise<Pcm | null>>();
  /** The decoded files of the storyboard's samples, counted against the media memory. */
  private readonly storyboardMemory = new StoryboardMemory();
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
    play: MixPlay,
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
    this.play = play;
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
    this.storyboardMemory.release();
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
      this.sent.delete(key);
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
   * The play's sounds, worked out once, with the samples of every skin a game sound clip of
   * `timeline` chose. A skin that cannot be loaded is told once, and its clips play the play's own.
   */
  private async soundsOf(timeline: Readonly<EditTimeline>): Promise<PlaySounds> {
    this.sounds ??= playSounds(this.play.play, this.play.events);
    await this.sounds.ensureSkins(
      gameSoundSkinIds(timeline, currentStyles()),
      loadSoundSkin,
      (skinId, error) => {
        console.warn('A skin of the game sound could not be loaded:', error);
        this.tell(
          `The skin “${skinId}” could not be loaded; its game sound plays in another skin.`,
        );
      },
    );
    return this.sounds;
  }

  /** Measures the project again, though it was measured for what it is now ("Analyze now"). */
  analyze(): Promise<void> {
    this.tracker.analyze();
    return this.refreshLoudness();
  }

  /** The mixing of the plan from video `ms` on (looping when `loop` is given and the start is inside it), handed to the worker. */
  async begin(ms: number, mode: FeedStart['mode'], loop: MixLoop | null): Promise<void> {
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
    const assets = await this.assetsFor(
      [first, lap].flatMap((entry) => (entry === null ? [] : [entry.plan])),
      media.sounds,
    );
    if (gen !== this.generation || this.disposed) return;
    this.handOver(assets);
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
  private async measure(project: MixProject, sounds: PlaySounds, media: MixedMedia): Promise<void> {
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
    sounds: PlaySounds,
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
      solo: { preview: false, tracks: new Set() },
      range: null,
    });
    // The song and the samples are named by URL in the plan: what is under the URLs is in the key.
    const sources = await mixSources(plan, this.play.songUrl, this.digests);
    const key = await mixKey(plan, sources);
    // Only the tracker knows whether this mix is measured, being measured or still wanted.
    if (this.tracker.keyed(mine, key) !== 'send') return;
    const assets = await this.assetsFor([plan], media.sounds);
    // The mix was given up, or another one took its place, while the files were decoded.
    if (!this.tracker.wanted(key)) return;
    this.handOver(assets);
    this.announceSparse(media.sounds);
    // The worker mixes and measures the plan as the page gives it the windows, a stretch at a time.
    const id = this.sound.measure(plan, sources);
    this.feeding = id;
    this.tracker.sent(key, id);
    void this.feedMeasure(id, plan, media).catch((error: unknown) => {
      console.error('The preview could not measure the loudness:', error);
      if (error instanceof MediaSoundError) this.tell(error.message);
      if (this.feeding !== id) return;
      // Given up: the same project is measured again by the next mixing.
      this.feeding = null;
      this.sound.measure(null, new Map());
      this.tracker.answer(null, id);
      this.tracker.failed(mine);
    });
  }

  /**
   * The end (video ms) of the stretch of `plan` that is measured next, from `from`: whole blocks
   * of the mix, as many as read about `MEASURE_CHUNK_WINDOWS` windows of media sounds, and at
   * least one.
   */
  private chunkEnd(media: MixedMedia, plan: MixPlan, from: number): number {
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
  private async feedMeasure(id: number, plan: MixPlan, media: MixedMedia): Promise<void> {
    const total = plan.durationMs;
    /** The windows each sound has on the page for the stretch read last. */
    let held = new Map<string, Set<number>>();
    /** Lets go of the windows of `held` that `keep` does not name and the playing sound does not hold. */
    const release = (keep: ReadonlyMap<string, ReadonlySet<number>>): void => {
      for (const [key, windows] of held) {
        const sound = media.sounds.get(key);
        if (!(sound instanceof SparsePcm)) continue;
        for (const window of windows) {
          if (keep.get(key)?.has(window) !== true && !this.workerWindows.holds(key, window)) {
            sound.delete(window);
          }
        }
      }
    };
    /** The stretch from `from`: where it ends and what the worker is given for it; null if the measure was given up. */
    const read = async (from: number): Promise<Stretch | null> => {
      if (this.feeding !== id || this.disposed) return null;
      const to = this.chunkEnd(media, plan, from);
      const read = new Map<string, [number, Float32Array[]][]>();
      const now = new Map<string, Set<number>>();
      await this.inTurn(async () => {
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
      let stretch = await read(await this.sound.measureStart(id));
      while (stretch !== null) {
        const next: Promise<Stretch | null> | null = stretch.to >= total ? null : read(stretch.to);
        // Its failure is told when it is waited for, not here, while the worker is busy.
        next?.catch(() => undefined);
        if (!(await this.sound.measureChunk(id, stretch.chunk))) return;
        stretch = next === null ? null : await next;
      }
    } finally {
      void this.inTurn(async () => release(new Map()));
    }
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
    media: ReadonlyMap<string, MixSound>,
  ): Promise<Assets> {
    const wanted = sampleUrls(plans).filter((key) => !this.sent.has(key) && !media.has(key));
    const [music, decoded] = await Promise.all([
      this.songSent || this.play.songUrl === null
        ? Promise.resolve(this.songSent ? undefined : null)
        : this.decodeOnce(this.play.songUrl),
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
  private handOver(assets: Assets): void {
    const music = assets.music !== undefined && !this.songSent ? assets.music : undefined;
    const samples = assets.samples.filter(([key]) => !this.sent.has(key));
    if (music !== undefined || samples.length > 0) this.sound.addAssets(music, samples);
    if (music !== undefined) this.songSent = true;
    for (const key of assets.keys) this.sent.add(key);
  }
}

/** A stretch of the mix read for the measure: where it ends, and what the worker is given for it. */
interface Stretch {
  /** Video ms. */
  readonly to: number;
  readonly chunk: MeasureChunk;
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
