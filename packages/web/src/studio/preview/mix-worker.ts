/**
 * The mix worker of the studio's preview: mixes the plan it is given (`MixFeeder`) a little ahead
 * of what the audio worklet holds and sends it the chunks over a port of their own, so the sound
 * goes on whatever the page is busy with.
 */

import { measureLoudness, normalizationGain } from '../../export/audio/loudness.ts';
import type { MixPlan, Pcm } from '../../export/audio/mix-types.ts';
import { mix } from '../../export/audio/mixer.ts';
import { MixFeeder } from './mix-feeder.ts';
import type { Tick, ToStream, ToWorker } from './audio-protocol.ts';
import { PREVIEW_RATE } from './preview-stream.ts';

/** How much sound is kept mixed ahead of the playhead: half a second. */
const TARGET_FRAMES = PREVIEW_RATE / 2;
/** How often it looks whether more is wanted, ms. */
const PUMP_MS = 10;

/** Mutable copies of what a `MixAssets` has: the sound arrives in messages. */
const assets = { music: null as Pcm | null, samples: new Map<string, Pcm>() };
const feeder = new MixFeeder(assets);
let stream: MessagePort | null = null;
/** What the worklet held at its last tick, and the chunks sent that it had not taken in by then. */
let held = 0;
let sentSeq = 0;
let inFlight: { seq: number; frames: number }[] = [];
let ended = false;

const onTheWay = (): number => inFlight.reduce((sum, chunk) => sum + chunk.frames, 0);

function pump(): void {
  if (stream === null || feeder.gen === null || ended) return;
  const port = stream;
  const more = feeder.fill(held + onTheWay(), TARGET_FRAMES, (chunk) => {
    const frames = chunk.left.length;
    const seq = ++sentSeq;
    const message: ToStream = { type: 'chunk', seq, ...chunk };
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
 * Mixes the whole of `plan` as the export does (in blocks, between the pumps), measures it, and
 * tells the worklet the gain that normalises it to `target` LUFS: what the export multiplies its
 * mix by. Nothing is told if a newer measuring came meanwhile.
 */
async function measure(plan: MixPlan | null, target: number | null): Promise<void> {
  measuring?.abort();
  const control = new AbortController();
  measuring = control;
  let gain = 1;
  if (plan !== null && target !== null) {
    try {
      const pcm = await mix(plan, assets, { signal: control.signal });
      gain = normalizationGain(measureLoudness(pcm), target);
    } catch (error) {
      if (control.signal.aborted) return;
      console.error('The preview could not measure the loudness:', error);
    }
  }
  if (control.signal.aborted || stream === null) return;
  stream.postMessage({ type: 'gain', gain } satisfies ToStream);
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  switch (message.type) {
    case 'assets':
      if (message.music !== undefined) assets.music = message.music;
      for (const [key, pcm] of message.samples) assets.samples.set(key, pcm);
      return;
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
      void measure(message.plan, message.target);
      return;
    case 'stop':
      ended = true;
      measuring?.abort();
      return;
  }
};

setInterval(pump, PUMP_MS);
