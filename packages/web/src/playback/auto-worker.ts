/**
 * Generates Auto's frames off the main thread: the natural cursor takes
 * most of a second on a long map, which would freeze the player while an
 * option is dragged. The page sends the parsed beatmap once (`load`), then
 * one `generate` per choice; each answer carries the request's id and the
 * frames packed (see `frame-pack.ts`), handed over without a copy.
 */

import { processBeatmap } from '@ord/core';
import type { AppliedMod, Beatmap, NormalizedAutoCursor, ProcessedBeatmap } from '@ord/core';
import { autoFrames } from './auto-frames.ts';
import { packFrames } from './frame-pack.ts';
import type { PackedFrames } from './frame-pack.ts';

export type AutoWorkerRequest =
  | { readonly type: 'load'; readonly parsed: Beatmap; readonly mods: readonly AppliedMod[] }
  | { readonly type: 'generate'; readonly id: number; readonly cursor: NormalizedAutoCursor };

export type AutoWorkerResponse =
  | { readonly id: number; readonly frames: PackedFrames }
  | { readonly id: number; readonly error: string };

let beatmap: ProcessedBeatmap | null = null;
let mods: readonly AppliedMod[] = [];

self.addEventListener('message', (event: MessageEvent<AutoWorkerRequest>) => {
  const request = event.data;
  if (request.type === 'load') {
    beatmap = processBeatmap(request.parsed, { mods: request.mods });
    mods = request.mods;
    return;
  }
  let response: AutoWorkerResponse;
  try {
    if (beatmap === null) throw new Error('No beatmap is loaded.');
    response = { id: request.id, frames: packFrames(autoFrames(beatmap, request.cursor, mods)) };
  } catch (error) {
    response = { id: request.id, error: String(error) };
  }
  const transfer = 'frames' in response ? [response.frames.data.buffer] : [];
  self.postMessage(response, { transfer });
});
