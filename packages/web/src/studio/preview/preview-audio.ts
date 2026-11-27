/**
 * The sound of the studio's preview on the page: an audio context of its own at the mix's rate
 * (48 kHz), the worklet that plays the stream (`preview-worklet.ts`) and the worker that mixes it
 * (`mix-worker.ts`). The page hands it what to mix (`begin`), says whether it plays, and reads
 * where in the video the sound is (`videoMs`): that is the preview's clock, which the picture follows.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import workletUrl from './preview-worklet.ts?worker&url';
import { audioCapture, captureNode, trace } from '../../audio/capture/audio-capture.ts';
import { noteSound, tapRecorder } from '../../audio/capture/tap-recorder.ts';
import type { MeasureChunk, Tap, Tick, ToPage, ToWorker, ToWorklet } from './audio-protocol.ts';
import { SeekGate } from './seek-gate.ts';
import { LevelBank } from './level-bank.ts';
import type { MeterReading } from './level-bank.ts';
import type { FeedStart } from './mix-feeder.ts';
import { PREVIEW_RATE } from './preview-stream.ts';

/** What the page needs of the sound, however it is played (the tests use a fake). */
export interface PreviewSound {
  /** Hands the worker the decoded sound the plans refer to (what it has already is kept). */
  addAssets(music: Pcm | null | undefined, samples: readonly [string, Pcm][]): void;
  /**
   * Hands the worker windows of the sound `key` of a media file (the sound is `frames` long at
   * `sampleRate`, with `channelCount` channels; the arrays given are the worker's to keep) and
   * tells it which to let go of.
   */
  addWindows(
    key: string,
    sound: { sampleRate: number; frames: number; channelCount: number },
    add: readonly (readonly [number, readonly Float32Array[]])[],
    drop: readonly number[],
  ): void;
  /** Has the worker forget the sound `key` (a media file that left the project), with its windows. */
  forgetSound(key: string): void;
  /** Mixes `start` from now on. */
  begin(start: FeedStart): void;
  /**
   * Has the whole mix of `plan` mixed and measured in the background, as the export measures it;
   * the answer comes to `onLoudness`. A measure under way is given up for it; without a plan it
   * is only given up. `sources` are the digests of the files the plan plays from (`mixSources`).
   * Returns the id of the measure, which its answer carries.
   */
  measure(plan: MixPlan | null, sources: ReadonlyMap<string, string>): number;
  /**
   * The video time (ms) the measure `id` is to be given the mix from, once the worker has said (a
   * mix like one measured before is measured from where it differs); 0 when the measure was given
   * up or failed before that.
   */
  measureStart(id: number): Promise<number>;
  /**
   * Gives the measure `id` its next stretch (the windows are the worker's to keep). Resolves with
   * true once the stretch is mixed and measured and the measure goes on (give it the next), false
   * when it does not: the mix is all measured (the answer comes to `onLoudness`), or the measure
   * was given up for a newer `measure`, or failed.
   */
  measureChunk(id: number, chunk: MeasureChunk): Promise<boolean>;
  /**
   * Calls `listener` with what the latest `measure` found (null: the mix could not be measured),
   * once it is known; a measure given up for a newer one reports nothing.
   */
  onLoudness(listener: (result: LoudnessMeasurement | null, id: number) => void): void;
  /** Calls `listener` with how much of the latest `measure` is done, 0–1, as it goes. */
  onProgress(listener: (fraction: number) => void): void;
  /** Calls `listener` when the mix worker fails (it could not be loaded, or it died): nothing it was asked for will come. */
  onFailure(listener: (error: unknown) => void): void;
  /** Calls `listener` with a guess at the mix's loudness from the song alone, once the song is there. */
  onEstimate(listener: (estimate: LoudnessMeasurement) => void): void;
  /** Multiplies the sound by `gain` (1: not at all) from now on, ramping to it: the loudness normalisation. */
  setNormalization(gain: number, normalizing: boolean, gen?: number): void;
  /** The mixing `gen` is of a project the gains held so far were not measured for (see `PreviewStream.seal`). */
  sealMix(gen: number): void;
  setPlaying(playing: boolean): void;
  /** Forgets the sound held from where the playhead was (it plays on from elsewhere now): it is silent until a mixing arrives. */
  discard(): void;
  /** The master volume, 0–1 (the player's volume control). */
  setVolume(volume: number): void;
  /**
   * Where the sound is in the video, ms; null before there is any. It moves on between the
   * worklet's reports, and stands still while the sound is paused, starved or all played.
   */
  videoMs(): number | null;
  /**
   * The peaks of the tracks and of the mix at the sound being heard (what the mixer's meters
   * show); null while it is not playing or the worker has reported none for this place.
   */
  levels(): MeterReading | null;
  /** Whether the sound is all played (the video's end). */
  readonly drained: boolean;
  /** Whether it has been starved of sound since playing began (the mix could not keep up). */
  readonly starved: boolean;
  dispose(): void;
}

/** How long after the sound is paused its audio context is suspended, ms. */
const IDLE_SUSPEND_MS = 3000;

export class PreviewAudio implements PreviewSound {
  private readonly context: AudioContext;
  private readonly node: AudioWorkletNode;
  private readonly volume: GainNode;
  private readonly worker: Worker;
  private readonly bank = new LevelBank();
  private tick: Tick | null = null;
  /** The listening volume last set, for the test build's capture (NaN: none yet). */
  private listened = Number.NaN;
  private measures = 0;
  /** Waits for the worker to say the stretch of the latest measure is done, if one is waiting. */
  private chunkDone: ((more: boolean) => void) | null = null;
  /** Waits for the worker to say where the latest measure begins, if one is waiting. */
  private startDone: ((fromMs: number) => void) | null = null;
  /** Where the worker said the latest measure begins, when it said so before anyone asked. */
  private startedAt: number | null = null;
  private loudnessListener: ((result: LoudnessMeasurement | null, id: number) => void) | null =
    null;
  private progressListener: ((fraction: number) => void) | null = null;
  private estimateListener: ((estimate: LoudnessMeasurement) => void) | null = null;
  private failureListener: ((error: unknown) => void) | null = null;
  /** Which reports of the sound the clock believes after a move (the clock waits for the mixing that answers it). */
  private readonly gate = new SeekGate();
  /** Stops the context a while after the sound is paused, so that it does not run for nothing. */
  private idle: ReturnType<typeof setTimeout> | null = null;

  private constructor(context: AudioContext, node: AudioWorkletNode, volume: GainNode) {
    this.context = context;
    this.node = node;
    this.volume = volume;
    this.worker = new Worker(new URL('./mix-worker.ts', import.meta.url), { type: 'module' });
    // The worker sends the sound to the worklet directly, so the page's busy moments do not reach it.
    const channel = new MessageChannel();
    this.toWorklet({ type: 'link', port: channel.port1 }, [channel.port1]);
    this.toWorker({ type: 'link', port: channel.port2 }, [channel.port2]);
    node.port.onmessage = (event: MessageEvent<Tick | Tap>) => {
      if (event.data.type === 'tap') {
        tapRecorder?.take(event.data);
        const { frame, left, right } = event.data;
        audioCapture?.push('preview-worklet', 'preview', frame, left, right);
      } else this.tick = event.data;
    };
    this.worker.onmessage = (event: MessageEvent<ToPage>) => {
      const message = event.data;
      if (__ORD_TEST_HOOKS__ && message.type === 'loudness') noteSound(`loudness ${message.id}`);
      if (message.type === 'levels') this.bank.push(message);
      else if (message.type === 'estimate') this.estimateListener?.(message.measurement);
      // An answer to a measure that a newer one has replaced says nothing of the project now.
      else if (message.id !== this.measures) return;
      else if (message.type === 'started') {
        this.startedAt = message.fromMs;
        this.endStart(message.fromMs);
      } else if (message.type === 'progress') this.progressListener?.(message.fraction);
      else if (message.type === 'measured') this.endChunk(true);
      else {
        this.endChunk(false);
        this.endStart(0);
        this.loudnessListener?.(message.result, message.id);
      }
    };
    this.worker.onerror = (event: ErrorEvent) => {
      this.endChunk(false);
      this.endStart(0);
      this.failureListener?.(event.error ?? event.message);
    };
  }

  /**
   * Makes the sound, once the page may start an audio context (call it from the user's action).
   * It is heard at `volume` (the listening volume, 0-1) from its first block: a new gain node
   * would otherwise pass everything at full level until the first `setVolume`.
   */
  static async create(volume: number): Promise<PreviewAudio> {
    const context = new AudioContext({
      sampleRate: EXPORT_SAMPLE_RATE,
      latencyHint: 'interactive',
    });
    try {
      await context.audioWorklet.addModule(workletUrl);
      const node = new AudioWorkletNode(context, 'preview-stream', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const listening = context.createGain();
      listening.gain.value = volume;
      node.connect(listening).connect(context.destination);
      if (__ORD_TEST_HOOKS__) {
        audioCapture?.context('preview', context);
        trace('preview', `sound made, listening volume ${volume.toFixed(4)}`);
        // The samples that reach the speakers, after the listening volume. The capture is only a
        // help to find a fault: when it cannot be set up the sound plays without it.
        await captureNode(listening, 'preview', 'preview-listening', (block) =>
          tapRecorder?.takeFinal(block),
        ).catch((error: unknown) => {
          console.warn('The audio capture could not tap the preview output:', error);
        });
      }
      return new PreviewAudio(context, node, listening);
    } catch (error) {
      void context.close();
      throw error;
    }
  }

  private toWorker(message: ToWorker, transfer: Transferable[] = []): void {
    this.worker.postMessage(message, transfer);
  }

  private toWorklet(message: ToWorklet, transfer: Transferable[] = []): void {
    this.node.port.postMessage(message, transfer);
  }

  addAssets(music: Pcm | null | undefined, samples: readonly [string, Pcm][]): void {
    const transfer: Transferable[] = [];
    for (const pcm of [music, ...samples.map(([, sound]) => sound)]) {
      for (const channel of pcm?.channels ?? []) transfer.push(channel.buffer);
    }
    this.toWorker({ type: 'assets', music, samples }, transfer);
  }

  addWindows(
    key: string,
    sound: { sampleRate: number; frames: number; channelCount: number },
    add: readonly (readonly [number, readonly Float32Array[]])[],
    drop: readonly number[],
  ): void {
    const transfer = add.flatMap(([, channels]) => channels.map((channel) => channel.buffer));
    this.toWorker({ type: 'windows', key, ...sound, add, drop }, transfer);
  }

  forgetSound(key: string): void {
    this.toWorker({ type: 'forget', key });
  }

  begin(start: FeedStart): void {
    // An unanswered move adopts whichever mixing begins first, so a seek's mixing must have bumped
    // the generation synchronously before this call (the mix does): no splice can come in between.
    if (__ORD_TEST_HOOKS__) noteSound(`begin ${start.mode} ${start.gen}`);
    this.gate.began(start.gen, start.mode === 'seek');
    this.toWorker({ type: 'begin', start });
  }

  discard(): void {
    this.gate.moved();
    this.tick = null;
    this.bank.clear();
    this.toWorklet({ type: 'clear' });
  }

  measure(plan: MixPlan | null, sources: ReadonlyMap<string, string>): number {
    // A stretch that is waited for belongs to the measure that is given up now.
    this.endChunk(false);
    this.endStart(0);
    this.startedAt = null;
    const id = ++this.measures;
    if (__ORD_TEST_HOOKS__) noteSound(`measure ${id}`);
    this.toWorker({ type: 'measure', id, plan, sources: [...sources] });
    return id;
  }

  measureStart(id: number): Promise<number> {
    if (id !== this.measures) return Promise.resolve(0);
    if (this.startedAt !== null) return Promise.resolve(this.startedAt);
    this.endStart(0);
    return new Promise((resolve) => {
      this.startDone = resolve;
    });
  }

  /** Settles the wait for where the measure begins. */
  private endStart(fromMs: number): void {
    const done = this.startDone;
    this.startDone = null;
    done?.(fromMs);
  }

  measureChunk(id: number, chunk: MeasureChunk): Promise<boolean> {
    if (id !== this.measures) return Promise.resolve(false);
    this.endChunk(false);
    const transfer = chunk.sounds.flatMap((sound) =>
      sound.windows.flatMap(([, channels]) => channels.map((channel) => channel.buffer)),
    );
    return new Promise((resolve) => {
      this.chunkDone = resolve;
      this.toWorker({ type: 'measureChunk', id, chunk }, transfer);
    });
  }

  /** Settles the stretch that is waited for. */
  private endChunk(more: boolean): void {
    const done = this.chunkDone;
    this.chunkDone = null;
    done?.(more);
  }

  onLoudness(listener: (result: LoudnessMeasurement | null, id: number) => void): void {
    this.loudnessListener = listener;
  }

  onProgress(listener: (fraction: number) => void): void {
    this.progressListener = listener;
  }

  onEstimate(listener: (estimate: LoudnessMeasurement) => void): void {
    this.estimateListener = listener;
  }

  onFailure(listener: (error: unknown) => void): void {
    this.failureListener = listener;
  }

  setNormalization(gain: number, normalizing: boolean, gen?: number): void {
    if (__ORD_TEST_HOOKS__) noteSound(`gain ${gain.toFixed(4)}`);
    this.toWorker(
      gen === undefined
        ? { type: 'gain', gain, normalizing }
        : { type: 'gain', gain, normalizing, gen },
    );
  }

  sealMix(gen: number): void {
    if (__ORD_TEST_HOOKS__) noteSound(`seal ${gen}`);
    this.toWorker({ type: 'seal', gen });
  }

  setPlaying(playing: boolean): void {
    if (__ORD_TEST_HOOKS__) noteSound(`playing ${playing}`);
    if (this.idle !== null) clearTimeout(this.idle);
    this.idle = null;
    if (playing && this.context.state !== 'running') void this.context.resume();
    // What is heard is what left the stream a latency ago: the stream tells where that was.
    const latency = (this.context.outputLatency || 0) + this.context.baseLatency;
    this.toWorklet({ type: 'latency', frames: latency * PREVIEW_RATE });
    this.toWorklet({ type: 'playing', playing });
    if (!playing) {
      // Once the ramp down has played out, the audio thread need not run.
      this.idle = setTimeout(() => {
        this.idle = null;
        if (this.context.state === 'running') void this.context.suspend();
      }, IDLE_SUSPEND_MS);
    }
  }

  setVolume(volume: number): void {
    if (__ORD_TEST_HOOKS__ && this.listened !== volume) {
      this.listened = volume;
      trace('preview', `listening volume ${volume.toFixed(4)}`);
    }
    this.volume.gain.value = volume;
  }

  videoMs(): number | null {
    const { tick } = this;
    if (tick === null || tick.video === null) return null;
    // Until the sound moved to is the one playing, the clock has nothing to say.
    if (!this.gate.accepts(tick.gen)) return null;
    let frame = tick.video;
    if (tick.playing && !tick.starved && !tick.drained) {
      // The worklet said where the sound heard was at `tick.time`; it has gone on since.
      frame += Math.max(0, this.context.currentTime - tick.time) * PREVIEW_RATE;
    }
    return (frame * 1000) / PREVIEW_RATE;
  }

  levels(): MeterReading | null {
    const { tick } = this;
    if (tick === null || !tick.playing || tick.starved) return null;
    const ms = this.videoMs();
    return ms === null ? null : this.bank.at(Math.round((ms * PREVIEW_RATE) / 1000), tick.gen);
  }

  get drained(): boolean {
    return this.tick?.drained ?? false;
  }

  get starved(): boolean {
    return this.tick?.starved ?? false;
  }

  dispose(): void {
    trace('preview', 'sound disposed');
    if (this.idle !== null) clearTimeout(this.idle);
    this.endChunk(false);
    this.toWorker({ type: 'stop' });
    this.worker.terminate();
    this.node.port.onmessage = null;
    this.node.disconnect();
    void this.context.close();
  }
}
