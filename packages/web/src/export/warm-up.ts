/**
 * What an export that starts in the middle of a video has to go through first. A frame depends
 * on the frames before it only through what goes on from one frame to the next (a play's
 * session, an element's animation state), so the first frame to go through is the earliest one
 * from which every such thing the first drawn frame has was in every frame up to it.
 */

import { clipLayers } from '@ord/core/edit';
import type { Layer } from '@ord/core/edit';

/**
 * The keys of what `layers` draws that goes on from one frame to the next: the playbacks (by
 * session) and every element (by element id), whatever it reads: the compositor goes on with an
 * element that was in the previous frame wherever its data comes from, so one that reads the play
 * in one frame and the result on a card in the next is the same run.
 */
export function continuingKeys(layers: readonly Layer[]): Set<string> {
  const keys = new Set<string>();
  for (const layer of clipLayers(layers)) {
    if (layer.kind === 'play') keys.add(`session:${layer.session}`);
    else if (layer.kind === 'fail') keys.add(`session:fail:${layer.clipId}`);
    else if (layer.kind === 'element') {
      keys.add(`element:${layer.elementId}`);
      if (layer.data.kind === 'replay') keys.add(`session:${layer.data.session}`);
    }
  }
  return keys;
}

/**
 * The search for the first frame to go through (without drawing it) before drawing frame
 * `index`, as steps: the earliest frame from which every key of `index` is in every frame up to
 * `index`. `keysAt` gives the keys of a frame (see `continuingKeys`). `limit` stops the search that
 * many frames before `index`: a quicker start for a caller that can do with a frame that may
 * differ a little from the exact one. Each step is one frame looked at (it yields how many have
 * been), and the result is the generator's return value.
 */
function* scanStart(
  index: number,
  keysAt: (frame: number) => ReadonlySet<string>,
  limit: number,
): Generator<number, number, void> {
  const remaining = new Set(keysAt(index));
  let start = index;
  const earliest = Math.max(0, index - limit);
  for (let at = index - 1; at >= earliest && remaining.size > 0; at--) {
    const present = keysAt(at);
    for (const key of [...remaining]) if (!present.has(key)) remaining.delete(key);
    start = remaining.size === 0 ? at + 1 : at;
    yield index - at;
  }
  return start;
}

/**
 * How a long loop shares the main thread: `pace` returns a promise to wait for when it is time
 * to give the thread back (null otherwise), `stop` says the caller has moved on, and `progress`
 * hears how far the loop is whenever it gave the thread back and at its end.
 */
export interface LoopControl {
  readonly pace: () => Promise<void> | null;
  readonly stop: () => boolean;
  readonly progress?: (done: number, total: number) => void;
}

/**
 * The first frame to go through before drawing frame `index` (see `scanStart`), giving the main
 * thread back as `control` says and stopping when it says so: null when stopped. The search goes
 * back as far as `limit`, or to the first frame, so `total` of the progress it tells is that
 * many frames, though it often ends sooner.
 */
export async function warmUpStartPaced(
  index: number,
  keysAt: (frame: number) => ReadonlySet<string>,
  limit: number,
  control: LoopControl,
): Promise<number | null> {
  const total = Math.min(limit, index);
  const steps = scanStart(index, keysAt, limit);
  for (;;) {
    if (control.stop()) return null;
    const step = steps.next();
    if (step.done === true) return step.value;
    const wait = control.pace();
    if (wait !== null) {
      control.progress?.(step.value, total);
      await wait;
    }
  }
}

/**
 * Goes through frames `from` to `to - 1` with `step`, giving the main thread back as `control`
 * says. Returns the frame it got to: `to` when it went through all of them, else the first one
 * it did not go through (the caller moved on). `step` is not called for a frame after `stop`.
 */
export async function goThrough(
  from: number,
  to: number,
  step: (frame: number) => void,
  control: LoopControl,
): Promise<number> {
  let at = from;
  for (; at < to; at++) {
    if (control.stop()) return at;
    step(at);
    const wait = control.pace();
    if (wait !== null) {
      control.progress?.(at + 1 - from, to - from);
      await wait;
    }
  }
  control.progress?.(to - from, to - from);
  return at;
}

/** The slice of time a long loop works before it gives the main thread back, ms. */
const SLICE_MS = 8;

/**
 * A `LoopControl.pace`: asks to wait about every `sliceMs` of work. The clock and the way to
 * give the thread back can be replaced (the tests do).
 */
export function createPace(
  sliceMs: number = SLICE_MS,
  now: () => number = () => performance.now(),
  giveBack: () => Promise<void> = yieldToMain,
): () => Promise<void> | null {
  let since = now();
  return () => {
    if (now() - since < sliceMs) return null;
    return giveBack().then(() => {
      since = now();
    });
  };
}

/**
 * Lets the page handle its events and draw before the code goes on: the code goes on in a
 * message event, which waits behind the tasks already queued (input, timers, the frame). (Not
 * `scheduler.yield`: its continuation is put before the queued tasks of its priority, so a loop
 * that yields every few milliseconds with it keeps timers and the page's own messages waiting.)
 */
function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * Where a warm-up for frame `index` can go on from instead of starting over: `next` is the frame
 * the renderer's playbacks and elements are exactly at (they went through every frame of the
 * video before it, and none after), null when they are not exactly anywhere. Only a frame at or
 * after `next` can go on from it, and only when that is no more than `limit` frames (an exact
 * warm-up has no limit; a quick one has its own short start, which this one is no longer than).
 * Returns the frame to go through first, or null for a start over.
 */
export function resumeFrom(next: number | null, index: number, limit: number): number | null {
  return next !== null && next <= index && index - next <= limit ? next : null;
}
