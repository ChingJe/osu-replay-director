/**
 * The audio worklet of the studio's preview: plays the `PreviewStream` the mix worker feeds, and
 * tells the page where in the video it is. Everything it does is in `preview-stream.ts`; this is
 * the shell that the audio thread runs.
 */

import { PreviewStream } from './preview-stream.ts';
import type { Tap, Tick, ToStream, ToWorklet } from './audio-protocol.ts';

// The worklet scope's globals, which the DOM library does not describe.
declare const currentTime: number;
declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** How often it reports, in frames: 20 ms. */
const TICK_FRAMES = 960;

class PreviewProcessor extends AudioWorkletProcessor {
  private readonly stream = new PreviewStream();
  private link: MessagePort | null = null;
  private sinceTick = 0;
  /** The `seq` of the last chunk taken in. */
  private seq = 0;

  constructor() {
    super();
    this.port.onmessage = (event: MessageEvent<ToWorklet>) => {
      const message = event.data;
      if (message.type === 'link') {
        this.link = message.port;
        message.port.onmessage = (chunk: MessageEvent<ToStream>) => this.receive(chunk.data);
      } else if (message.type === 'playing') this.stream.setPlaying(message.playing);
      else if (message.type === 'latency') this.stream.setLatency(message.frames);
      else this.stream.clear();
    };
  }

  private receive(message: ToStream): void {
    if (message.type === 'chunk') {
      this.stream.push(message);
      this.seq = message.seq;
    } else if (message.type === 'gain')
      this.stream.setNormalization(message.gain, message.gen, message.normalizing);
    else this.stream.finish();
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [left, right] = outputs[0] ?? [];
    if (left === undefined) return true;
    const rightOut = right ?? left;
    this.stream.read(left, rightOut, left.length);
    if (__ORD_TEST_HOOKS__) {
      // Test builds only: what the output really is, block by block, for the tests to measure.
      const tap: Tap = {
        type: 'tap',
        frame: currentFrame,
        left: left.slice(),
        right: rightOut.slice(),
        norm: this.stream.normGain,
        gen: this.stream.gen,
      };
      this.port.postMessage(tap);
    }
    this.sinceTick += left.length;
    if (this.sinceTick >= TICK_FRAMES) {
      this.sinceTick = 0;
      const tick: Tick = {
        type: 'tick',
        video: this.stream.video,
        gen: this.stream.gen,
        buffered: this.stream.buffered,
        seq: this.seq,
        playing: this.stream.isPlaying,
        starved: this.stream.starved,
        drained: this.stream.drained,
        time: currentTime,
      };
      this.port.postMessage(tick);
      this.link?.postMessage(tick);
    }
    return true;
  }
}

registerProcessor('preview-stream', PreviewProcessor);
