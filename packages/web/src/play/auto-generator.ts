/**
 * Generates Auto's frames for one beatmap in a worker (`auto-worker.ts`),
 * so that the player keeps running while the natural cursor is worked out
 * for a new choice. Where a worker cannot be started (or fails), the frames
 * are generated on this thread instead.
 */

import type { AppliedMod, Beatmap, GameFrame, ProcessedBeatmap } from '@ord/core';
import { autoFrames } from './auto-frames.ts';
import type { AutoChoice } from './auto-frames.ts';
import type { AutoWorkerRequest, AutoWorkerResponse } from './auto-worker.ts';
import { unpackFrames } from './frame-pack.ts';

interface Pending {
  readonly choice: AutoChoice;
  resolve(frames: GameFrame[]): void;
}

export class AutoGenerator {
  private worker: Worker | null = null;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private readonly beatmap: ProcessedBeatmap;

  /**
   * `parsed` and `mods` make the worker's copy of `beatmap`
   * (`processBeatmap(parsed, { mods })`, as the playback made it).
   */
  constructor(beatmap: ProcessedBeatmap, parsed: Beatmap, mods: readonly AppliedMod[]) {
    this.beatmap = beatmap;
    try {
      this.worker = new Worker(new URL('./auto-worker.ts', import.meta.url), { type: 'module' });
    } catch (error) {
      console.warn('Auto is generated on the main thread:', error);
      return;
    }
    this.worker.addEventListener('message', (event: MessageEvent<AutoWorkerResponse>) =>
      this.answer(event.data),
    );
    this.worker.addEventListener('error', (event) => {
      console.warn('Auto is generated on the main thread:', event.message);
      this.fallBack();
    });
    const load: AutoWorkerRequest = { type: 'load', parsed, mods };
    this.worker.postMessage(load);
  }

  /** Auto's frames for `choice`. */
  generate(choice: AutoChoice): Promise<GameFrame[]> {
    if (this.worker === null) return Promise.resolve(autoFrames(this.beatmap, choice));
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, { choice, resolve });
      const request: AutoWorkerRequest = { type: 'generate', id, choice };
      this.worker?.postMessage(request);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }

  private answer(response: AutoWorkerResponse): void {
    const request = this.pending.get(response.id);
    if (!request) return;
    this.pending.delete(response.id);
    if ('frames' in response) {
      request.resolve(unpackFrames(response.frames));
      return;
    }
    console.warn('Auto could not be generated in the worker:', response.error);
    request.resolve(autoFrames(this.beatmap, request.choice));
  }

  /** The worker is gone: what it had not answered is generated here. */
  private fallBack(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const request of this.pending.values()) {
      request.resolve(autoFrames(this.beatmap, request.choice));
    }
    this.pending.clear();
  }
}
