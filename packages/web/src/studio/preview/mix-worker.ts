/**
 * The mix worker of the studio's preview: mixes the plan it is given (`MixFeeder`) a little ahead
 * of what the audio worklet holds and sends it the chunks over a port of their own, so the sound
 * goes on whatever the page is busy with.
 */

import type { Pcm } from '../../export/audio/mix-types.ts';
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
/** What the worklet held at its last tick, and what was sent since. */
let held = 0;
let sent = 0;
let ended = false;

function pump(): void {
  if (stream === null || feeder.gen === null || ended) return;
  const port = stream;
  const more = feeder.fill(held + sent, TARGET_FRAMES, (chunk) => {
    const message: ToStream = { type: 'chunk', ...chunk };
    port.postMessage(message, [chunk.left.buffer, chunk.right.buffer]);
    sent += chunk.left.length;
  });
  if (!more) {
    ended = true;
    port.postMessage({ type: 'end' } satisfies ToStream);
  }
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
        held = tick.data.buffered;
        sent = 0;
      };
      return;
    case 'begin':
      feeder.begin(message.start);
      held = 0;
      sent = 0;
      ended = false;
      pump();
      return;
    case 'stop':
      ended = true;
      return;
  }
};

setInterval(pump, PUMP_MS);
