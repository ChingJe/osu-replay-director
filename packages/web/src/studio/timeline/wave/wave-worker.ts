/**
 * The worker that reduces a decoded sound to its peaks (`reducePeaks`), so that a long file never
 * holds up the timeline. It takes the channels (transferred to it) and sends the peaks back.
 */

import { reducePeaks } from './peaks.ts';

/** What the page asks of the worker. */
export interface WaveRequest {
  id: number;
  channels: Float32Array[];
  sampleRate: number;
  binMs: number;
}

/** What the worker answers. */
export interface WaveResponse {
  id: number;
  peaks: Float32Array;
}

self.addEventListener('message', (event: MessageEvent<WaveRequest>) => {
  const { id, channels, sampleRate, binMs } = event.data;
  const peaks = reducePeaks(channels, sampleRate, binMs);
  const response: WaveResponse = { id, peaks };
  (self as unknown as Worker).postMessage(response, [peaks.buffer]);
});
