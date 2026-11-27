/**
 * The diagnostic capture of test builds (`ORD_TEST_HOOKS=1`): the last 30 s of what the
 * preview's and the player's audio outputs play, as raw samples, and a timeline of what the page
 * did, to find a sound that nobody asked for after the fact. The page's owner writes it to a
 * folder on request (Ctrl+Alt+Shift+D). Nothing here is used by builds without the test hooks.
 */

import { CaptureRing } from './capture-ring.ts';
import { LevelRecorder } from './level-recorder.ts';
import type { CaptureGap } from './capture-ring.ts';
import { blockLevels, summaryText } from './capture-summary.ts';
import type { GainEntry } from './capture-summary.ts';
import { encodeFloatWav } from './capture-wav.ts';

/** How much of each stream is kept, seconds. */
const KEEP_SECONDS = 30;
/** How long events are kept, seconds (a little over the samples). */
const KEEP_EVENTS_SECONDS = 40;

/** The most gain changes a tap keeps (a ramp makes one per block). */
const MAX_GAINS = 20_000;
/** How many of the oldest are dropped together once there are more than that. */
const GAINS_CHUNK = 1000;

/** The entries of `gains` that fall in what the ring kept, led by the one in force at its start. */
function keptGains(gains: readonly GainEntry[], startFrame: number): GainEntry[] {
  const inside = gains.filter(([frame]) => frame >= startFrame);
  const before = gains.filter(([frame]) => frame < startFrame).at(-1);
  return before === undefined ? inside : [[startFrame, before[1]], ...inside];
}

/** Something the page did, with both clocks of every audio context. */
export interface CaptureEvent {
  readonly source: string;
  readonly label: string;
  /** `performance.now()`, ms. */
  readonly perf: number;
  /** Every registered context's `currentTime` at the same moment, s. */
  readonly contextTimes: Readonly<Record<string, number>>;
}

/** One file of a capture, ready to be written to the capture's folder. */
export interface CaptureFile {
  readonly name: string;
  readonly data: Uint8Array;
}

interface Tap {
  readonly context: string;
  readonly sampleRate: number;
  readonly ring: CaptureRing;
  /** The gain the stream applied, wherever it changed: the context frame of a block and the gain at its end. */
  gains: GainEntry[];
}

class AudioCapture {
  private readonly contexts = new Map<string, BaseAudioContext>();
  private taps = new Map<string, Tap>();
  private events: CaptureEvent[] = [];
  /** The streams whose levels are being recorded for a test, and their recorders (made at the first block). */
  private readonly levels = new Map<string, LevelRecorder | null>();

  /**
   * Registers the audio context `name` ("preview", "player"). A context made again under the
   * name (the preview's sound is made again when its audio context is lost) keeps the streams of
   * the one before as `<tap>-previous`, whose frames count from its own start.
   */
  context(name: string, context: BaseAudioContext): void {
    if (this.contexts.get(name) === context) return;
    this.contexts.set(name, context);
    const next = new Map<string, Tap>();
    for (const [tapName, tap] of this.taps) {
      if (tap.context !== name) next.set(tapName, tap);
      else if (!tapName.endsWith('-previous')) next.set(`${tapName}-previous`, tap);
    }
    this.taps = next;
  }

  /** Adds a block of the stream `tap` of the context `context`; `frame` is the block's first sample's frame of that context. */
  push(
    tap: string,
    context: string,
    frame: number,
    left: Float32Array,
    right: Float32Array,
    gain?: { norm: number; crossing: boolean },
  ): void {
    let kept = this.taps.get(tap);
    if (kept === undefined) {
      const sampleRate = this.contexts.get(context)?.sampleRate ?? 48_000;
      kept = {
        context,
        sampleRate,
        ring: new CaptureRing(Math.round(sampleRate * KEEP_SECONDS)),
        gains: [],
      };
      this.taps.set(tap, kept);
    }
    if (gain !== undefined && kept.gains[kept.gains.length - 1]?.[1] !== gain.norm) {
      kept.gains.push(gain.crossing ? [frame, gain.norm, 1] : [frame, gain.norm]);
      // The oldest are dropped in chunks, not one at a time.
      if (kept.gains.length >= MAX_GAINS + GAINS_CHUNK) kept.gains.splice(0, GAINS_CHUNK);
    }
    kept.ring.push(frame, left, right);
    if (this.levels.has(tap)) {
      const recorder = this.levels.get(tap) ?? new LevelRecorder(kept.sampleRate);
      this.levels.set(tap, recorder);
      recorder.push(left, right);
    }
  }

  /** Starts recording the level of the stream `tap` every 10 ms (what a test reads of an output). */
  startLevels(tap: string): void {
    this.levels.set(tap, null);
  }

  /** Stops recording the levels of `tap` and gives what it played since `startLevels`. */
  stopLevels(tap: string): { rms: number[]; peak: number[] } {
    const recorder = this.levels.get(tap);
    this.levels.delete(tap);
    return recorder?.result() ?? { rms: [], peak: [] };
  }

  /** Notes that `label` happened now, with the time of every context. */
  event(source: string, label: string): void {
    const perf = performance.now();
    const contextTimes: Record<string, number> = {};
    for (const [name, context] of this.contexts) contextTimes[name] = context.currentTime;
    this.events.push({ source, label, perf, contextTimes });
    const from = perf - KEEP_EVENTS_SECONDS * 1000;
    if (this.events.length > 4000 || (this.events[0]?.perf ?? perf) < from) {
      this.events = this.events.filter((entry) => entry.perf >= from).slice(-4000);
    }
  }

  /** The files of what is kept: a WAV per tap, `events.json` and `summary.txt`. */
  files(): CaptureFile[] {
    const files: CaptureFile[] = [];
    const levels = [];
    const info: Record<
      string,
      {
        context: string;
        sampleRate: number;
        frames: number;
        startFrame: number;
        startTime: number;
        gaps: readonly CaptureGap[];
        gains?: readonly GainEntry[];
      }
    > = {};
    for (const [name, tap] of this.taps) {
      const kept = tap.ring.snapshot();
      if (kept === null) continue;
      files.push({
        name: `${name}.wav`,
        data: encodeFloatWav(kept.left, kept.right, tap.sampleRate),
      });
      const startTime = kept.startFrame / tap.sampleRate;
      levels.push({
        name,
        sampleRate: tap.sampleRate,
        startTime,
        gaps: kept.gaps.length,
        startFrame: kept.startFrame,
        ...(tap.gains.length === 0 ? {} : { gains: keptGains(tap.gains, kept.startFrame) }),
        ...blockLevels(kept.left, kept.right, tap.sampleRate),
      });
      info[name] = {
        context: tap.context,
        sampleRate: tap.sampleRate,
        frames: kept.left.length,
        startFrame: kept.startFrame,
        startTime,
        gaps: kept.gaps,
        ...(tap.gains.length === 0 ? {} : { gains: keptGains(tap.gains, kept.startFrame) }),
      };
    }
    const clocks: Record<string, { currentTime: number; perf: number }> = {};
    for (const [name, context] of this.contexts) {
      clocks[name] = { currentTime: context.currentTime, perf: performance.now() };
    }
    const json = { createdAt: new Date().toISOString(), clocks, taps: info, events: this.events };
    const encoder = new TextEncoder();
    files.push({ name: 'events.json', data: encoder.encode(JSON.stringify(json, null, 1)) });
    files.push({ name: 'summary.txt', data: encoder.encode(summaryText(levels)) });
    return files;
  }
}

/** The one capture of the page; there is none outside test builds. */
export const audioCapture: AudioCapture | null = __ORD_TEST_HOOKS__ ? new AudioCapture() : null;

/** Notes that `label` happened now, in the capture's timeline. Does nothing outside test builds. */
export function trace(source: string, label: string): void {
  audioCapture?.event(source, label);
}

/** A block of a stream that a tap heard: the context frame of its first sample, and its samples. */
export interface TappedBlock {
  readonly frame: number;
  readonly left: Float32Array;
  readonly right: Float32Array;
}

/**
 * Taps the output of `node` into the stream `tap` of the audio context `name` (an extra branch;
 * what is heard does not change), and then registers the context with the capture. `onBlock` also
 * gets every block. Rejects when the worklet cannot be loaded or the nodes cannot be made, and
 * the context is then not registered by it.
 */
export async function captureNode(
  node: AudioNode,
  name: string,
  tap: string,
  onBlock?: (block: TappedBlock) => void,
): Promise<void> {
  const capture = audioCapture;
  if (capture === null) return;
  const context = node.context as AudioContext;
  // The worklet's file is only loaded here, so that a normal build does not contain it.
  const { default: url } = await import('./tap-worklet.ts?worker&url');
  await context.audioWorklet.addModule(url);
  const worklet = new AudioWorkletNode(context, 'output-tap', { numberOfOutputs: 1 });
  worklet.port.onmessage = (event: MessageEvent<TappedBlock>) => {
    capture.push(tap, name, event.data.frame, event.data.left, event.data.right);
    onBlock?.(event.data);
  };
  node.connect(worklet).connect(context.destination);
  capture.context(name, context);
}
