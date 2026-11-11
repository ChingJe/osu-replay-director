/**
 * The mix worker of the studio's preview: mixes the plan it is given (`MixFeeder`) a little ahead
 * of what the audio worklet holds and sends it the chunks over a port of their own, so the sound
 * goes on whatever the page is busy with.
 */

import { estimateLoudnessAsync, measureLoudness } from '../../export/audio/loudness.ts';
import type { LoudnessMeasurement } from '../../export/audio/loudness.ts';
import type { MixPlan, MixSound, Pcm } from '../../export/audio/mix-types.ts';
import { SparsePcm } from '../../render/media/sparse-pcm.ts';
import { mix } from '../../export/audio/mixer.ts';
import { MixFeeder } from './mix-feeder.ts';
import type { Tick, ToPage, ToStream, ToWorker } from './audio-protocol.ts';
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

/** The measuring being done, so that a newer one can give it up. */
let measuring: AbortController | null = null;

/**
 * Mixes the whole of `plan` as the export does (in blocks, between the pumps) and measures it,
 * telling the page how far it is and what it found (`id` is the page's name for this measuring).
 * Nothing is told if a newer measuring came meanwhile; without a plan it only gives the one under
 * way up.
 */
async function measure(id: number, plan: MixPlan | null): Promise<void> {
  measuring?.abort();
  measuring = null;
  if (plan === null) return;
  const control = new AbortController();
  measuring = control;
  let result: LoudnessMeasurement | null = null;
  try {
    const pcm = await mix(plan, assets, {
      signal: control.signal,
      onProgress: (fraction) => {
        if (!control.signal.aborted) {
          self.postMessage({ type: 'progress', id, fraction } satisfies ToPage);
        }
      },
    });
    result = measureLoudness(pcm);
  } catch (error) {
    if (control.signal.aborted) return;
    console.error('The preview could not measure the loudness:', error);
  }
  if (control.signal.aborted) return;
  self.postMessage({ type: 'loudness', id, result } satisfies ToPage);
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
      void measure(message.id, message.plan);
      return;
    case 'gain':
      normGain = message.gain;
      stream?.postMessage({ type: 'gain', gain: message.gain } satisfies ToStream);
      return;
    case 'stop':
      ended = true;
      measuring?.abort();
      return;
  }
};

setInterval(pump, PUMP_MS);
