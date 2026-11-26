/**
 * The diagnostic capture of test builds (`ORD_TEST_HOOKS=1`): the last 30 s of what the
 * preview's and the player's audio outputs play, as raw samples, and a timeline of what the page
 * did, to find a sound that nobody asked for after the fact. The page's owner writes it to a
 * folder on request (Ctrl+Alt+Shift+D). Nothing here is used by builds without the test hooks.
 */

import { CaptureRing } from './capture-ring.ts';
import type { CaptureGap } from './capture-ring.ts';
import { blockLevels, summaryText } from './capture-summary.ts';
import { encodeFloatWav } from './capture-wav.ts';

/** How much of each stream is kept, seconds. */
const KEEP_SECONDS = 30;
/** How long events are kept, seconds (a little over the samples). */
const KEEP_EVENTS_SECONDS = 40;

/** Something the page did, with both clocks of every audio context. */
export interface CaptureEvent {
  readonly source: string;
  readonly label: string;
  /** `performance.now()`, ms. */
  readonly perf: number;
  /** Every registered context's `currentTime` at the same moment, s. */
  readonly contextTimes: Readonly<Record<string, number>>;
}

/** The files of a capture, ready to be written to one folder. */
export interface CaptureFiles {
  readonly files: { name: string; data: Uint8Array }[];
}

interface Tap {
  readonly context: string;
  readonly sampleRate: number;
  readonly ring: CaptureRing;
}

class AudioCapture {
  private readonly contexts = new Map<string, BaseAudioContext>();
  private taps = new Map<string, Tap>();
  private events: CaptureEvent[] = [];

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
  push(tap: string, context: string, frame: number, left: Float32Array, right: Float32Array): void {
    let kept = this.taps.get(tap);
    if (kept === undefined) {
      const sampleRate = this.contexts.get(context)?.sampleRate ?? 48_000;
      kept = { context, sampleRate, ring: new CaptureRing(Math.round(sampleRate * KEEP_SECONDS)) };
      this.taps.set(tap, kept);
    }
    kept.ring.push(frame, left, right);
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
  files(): CaptureFiles {
    const files: CaptureFiles['files'] = [];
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
        ...blockLevels(kept.left, kept.right, tap.sampleRate),
      });
      info[name] = {
        context: tap.context,
        sampleRate: tap.sampleRate,
        frames: kept.left.length,
        startFrame: kept.startFrame,
        startTime,
        gaps: kept.gaps,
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
    return { files };
  }
}

/** The one capture of the page. */
export const audioCapture = new AudioCapture();

/** Taps the output of `node` (the player's master) into the stream `tap` of context `name`. */
export async function captureNode(
  node: AudioNode,
  name: string,
  tap: string,
  workletUrl: string,
): Promise<void> {
  const context = node.context as AudioContext;
  audioCapture.context(name, context);
  await context.audioWorklet.addModule(workletUrl);
  const worklet = new AudioWorkletNode(context, 'output-tap', { numberOfOutputs: 1 });
  worklet.port.onmessage = (
    event: MessageEvent<{ frame: number; left: Float32Array; right: Float32Array }>,
  ) => audioCapture.push(tap, name, event.data.frame, event.data.left, event.data.right);
  node.connect(worklet).connect(context.destination);
}
