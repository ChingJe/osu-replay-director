/**
 * The mix worker of the studio's preview: mixes the plan it is given (`MixFeeder`) a little ahead
 * of what the audio worklet holds and sends it the chunks over a port of their own, so the sound
 * goes on whatever the page is busy with.
 */

import { EXPORT_SAMPLE_RATE } from '@ord/core';
import { estimateLoudnessAsync } from '../../export/audio/loudness.ts';
import { IncrementalMeasure, MeasureMemory } from '../../export/audio/incremental-measure.ts';
import type { MixPlan, MixSound, Pcm } from '../../export/audio/mix-types.ts';
import { MEASURED_MIXES_KEPT } from '@ord/core/edit';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import { MixFeeder } from './mix-feeder.ts';
import type { MeasureChunk, Tick, ToPage, ToStream, ToWorker } from './audio-protocol.ts';
import { PREVIEW_RATE } from './preview-stream.ts';

/** How much sound is kept mixed ahead of the playhead: half a second. */
const TARGET_FRAMES = PREVIEW_RATE / 2;
/** How often it looks whether more is wanted, ms. */
const PUMP_MS = 10;

/** Mutable copies of what a `MixAssets` has: the sound arrives in messages. */
const assets = { music: null as Pcm | null, samples: new Map<string, MixSound>() };

/** The most windows of one media sound held: the oldest go, as the page's choice of what to hold is only a hint of what is needed next. */
const MAX_HELD_WINDOWS = 40;
// Metered: the page's mixer shows the peaks of the tracks and of the mix.
const feeder = new MixFeeder(assets, true);
let stream: MessagePort | null = null;
/** What the worklet held at its last tick, and the chunks sent that it had not taken in by then. */
let held = 0;
let sentSeq = 0;
let inFlight: { seq: number; frames: number }[] = [];
let ended = false;
/** The loudness normalisation's gain the worklet was last told: the mix's meter shows the level after it. */
let normGain = 1;

const onTheWay = (): number => inFlight.reduce((sum, chunk) => sum + chunk.frames, 0);

function pump(): void {
  if (stream === null || feeder.gen === null || ended) return;
  const port = stream;
  const more = feeder.fill(held + onTheWay(), TARGET_FRAMES, (chunk) => {
    const frames = chunk.left.length;
    const seq = ++sentSeq;
    const { levels, ...sound } = chunk;
    const message: ToStream = { type: 'chunk', seq, ...sound };
    // The peaks go to the page first: sending the chunk detaches its buffers, not the peaks'.
    if (levels !== null) {
      const master = levels.master.map((peak) => peak * normGain);
      const report: ToPage = {
        type: 'levels',
        gen: chunk.gen,
        video: chunk.video,
        master,
        tracks: levels.tracks,
      };
      const transfer = [
        master.buffer,
        ...Object.values(levels.tracks).map((peaks) => peaks.buffer),
      ];
      self.postMessage(report, { transfer });
    }
    port.postMessage(message, [chunk.left.buffer, chunk.right.buffer]);
    inFlight.push({ seq, frames });
  });
  if (!more) {
    ended = true;
    port.postMessage({ type: 'end' } satisfies ToStream);
  }
}

/** The measure under way: the mix it renders a stretch at a time and measures. */
interface MeasureRun {
  readonly id: number;
  /** Aborted when a newer measure (or none) takes its place. */
  readonly control: AbortController;
  /** The mix, mixed and measured from where the measures before leave it to be. */
  readonly measure: IncrementalMeasure;
  /** What the mixer reads the samples from: the whole sounds the page handed over, and this measure's own windows. */
  readonly samples: Map<string, MixSound>;
}

let measuring: MeasureRun | null = null;

/** The measured mixes the next measure starts from (the worker lives as long as the project's preview). */
const measured = new MeasureMemory(MEASURED_MIXES_KEPT);

/**
 * Begins measuring the whole mix of `plan` as the export does (`id` is the page's name for this
 * measure); the page then gives it the mix a stretch at a time (`measureChunk`), from the time
 * that `started` says. A measure under way is given up for it, and without a plan it only gives
 * the one under way up. The sounds read a window at a time are the measure's own: the windows
 * the playing sound holds are neither read nor let go of by it.
 */
function beginMeasure(
  id: number,
  plan: MixPlan | null,
  sources: ReadonlyMap<string, string>,
): void {
  measuring?.control.abort();
  measuring = null;
  if (plan === null) return;
  const samples = new Map<string, MixSound>(
    [...assets.samples].filter(([, sound]) => !(sound instanceof SparsePcm)),
  );
  try {
    const measure = new IncrementalMeasure(
      plan,
      { music: assets.music, samples },
      sources,
      measured,
    );
    measuring = { id, control: new AbortController(), measure, samples };
    const fromMs = (measure.startFrame * 1000) / EXPORT_SAMPLE_RATE;
    self.postMessage({ type: 'started', id, fromMs } satisfies ToPage);
  } catch (error) {
    console.error('The preview could not measure the loudness:', error);
    self.postMessage({ type: 'loudness', id, result: null } satisfies ToPage);
  }
}

/**
 * Mixes the next stretch of measure `id` into its meter, with the windows the page gave for it,
 * and tells the page how far it is (`measured`, or `loudness` once the whole mix is measured).
 * Nothing is told if a newer measure came meanwhile.
 */
async function measureChunk(id: number, chunk: MeasureChunk): Promise<void> {
  const run = measuring;
  if (run === null || run.id !== id) return;
  try {
    for (const info of chunk.sounds) {
      let sound = run.samples.get(info.key);
      if (!(sound instanceof SparsePcm)) {
        sound = new SparsePcm(info.sampleRate, info.frames, info.channelCount);
        run.samples.set(info.key, sound);
      }
      // The stretch before is let go of: only what this stretch reads is held.
      for (const window of sound.held()) sound.delete(window);
      for (const [window, channels] of info.windows) sound.set(window, channels);
    }
    await run.measure.run({
      signal: run.control.signal,
      until: chunk.until,
      onProgress: (fraction) => {
        if (!run.control.signal.aborted) {
          self.postMessage({ type: 'progress', id, fraction } satisfies ToPage);
        }
      },
    });
    const result = run.measure.result;
    if (result !== null) {
      measuring = null;
      self.postMessage({ type: 'loudness', id, result } satisfies ToPage);
    } else {
      self.postMessage({ type: 'measured', id } satisfies ToPage);
    }
  } catch (error) {
    if (run.control.signal.aborted) return;
    console.error('The preview could not measure the loudness:', error);
    measuring = null;
    self.postMessage({ type: 'loudness', id, result: null } satisfies ToPage);
  }
}

/** Lets the pump and the messages have the thread (between the slices of a long piece of work). */
const pause = (): Promise<void> =>
  new Promise((resolve) => {
    // A message, not a timer: nested timers are held back to 4 ms each, which for a guess of
    // many slices is a good part of a second of waiting.
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });

/**
 * Tells the page what the song alone sounds like, when it came: a guess at the whole mix's
 * loudness. Worked out in slices, so that the mix being fed to the sound is not held up by it.
 */
async function estimate(song: Pcm): Promise<void> {
  const measurement = await estimateLoudnessAsync(song, pause);
  self.postMessage({ type: 'estimate', measurement } satisfies ToPage);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case 'assets':
      if (message.music !== undefined) assets.music = message.music;
      for (const [key, pcm] of message.samples) assets.samples.set(key, pcm);
      if (message.music != null) void estimate(message.music);
      return;
    case 'windows': {
      let sound = assets.samples.get(message.key);
      if (!(sound instanceof SparsePcm)) {
        sound = new SparsePcm(message.sampleRate, message.frames, message.channelCount);
        assets.samples.set(message.key, sound);
      }
      for (const [window, channels] of message.add) sound.set(window, channels);
      for (const window of message.drop) sound.delete(window);
      // Only the newest windows are kept (the numbers are in the order they arrived).
      const held = sound.held();
      for (const window of held.slice(0, Math.max(0, held.length - MAX_HELD_WINDOWS))) {
        sound.delete(window);
      }
      return;
    }
    case 'link':
      stream = message.port;
      stream.onmessage = (tick: MessageEvent<Tick>) => {
        // What the tick holds includes the chunks up to its `seq`; the later ones are still on their way
        // (counting them keeps a late tick from having them sent twice).
        held = tick.data.buffered;
        inFlight = inFlight.filter((chunk) => chunk.seq > tick.data.seq);
      };
      return;
    case 'begin':
      feeder.begin(message.start);
      held = 0;
      inFlight = [];
      ended = false;
      pump();
      return;
    case 'measure':
      beginMeasure(message.id, message.plan, new Map(message.sources));
      return;
    case 'measureChunk':
      void measureChunk(message.id, message.chunk);
      return;
    case 'gain':
      normGain = message.gain;
      stream?.postMessage({ type: 'gain', gain: message.gain } satisfies ToStream);
      return;
    case 'stop':
      ended = true;
      measuring?.control.abort();
      return;
  }
};

setInterval(pump, PUMP_MS);
