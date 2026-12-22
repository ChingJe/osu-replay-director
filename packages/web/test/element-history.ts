/**
 * Compares what an element shows after a fresh first update with what it shows after the frames
 * before it (see `element-purity.test.ts` for why the export needs them to be the same).
 */
import type { HudElement } from '../src/render/hud/element.ts';
import { drawsInk, textsIn, treeOf } from './display-tree.ts';
import type { Frame } from './hud-play-frames.ts';

/** What an element shows: its display and its underlay, if it has one. */
function shownBy(part: HudElement): unknown {
  return [treeOf(part.display), part.underlay === undefined ? null : treeOf(part.underlay)];
}

/** The frames an element is brought to; an update at each of them is what a drawn frame does. */
export function update(part: HudElement, frame: Frame): void {
  part.update(frame.hud, frame.time);
}

export function drawsSomething(part: HudElement): boolean {
  return drawsInk(part.display) || (part.underlay !== undefined && drawsInk(part.underlay));
}

export function textsShown(part: HudElement): string[] {
  return textsIn(part.display);
}

/** What an element shows now, as text, for comparing. */
export function shownText(part: HudElement): string {
  return JSON.stringify(shownBy(part));
}

/**
 * What differs at the frames of the indexes `compared`, between a fresh element updated there
 * only, one updated at every frame up to it, and one updated at every `skip`th frame and the
 * compared ones (a warm-up that skipped most). Empty when the element is a function of the frame.
 */
export function differencesAt(
  make: () => HudElement,
  frames: readonly Frame[],
  compared: readonly number[],
  skip = 37,
): string[] {
  // Before the pass and from the last frame back: a value the elements share (a variable of a
  // module) would otherwise be the one an element of the pass has just written.
  const expectedAt = new Map<number, string>();
  for (const i of [...compared].sort((a, b) => b - a)) {
    const fresh = make();
    update(fresh, frames[i]!);
    expectedAt.set(i, shownText(fresh));
    fresh.destroy();
  }
  const everyFrame = make();
  const sparse = make();
  const found: string[] = [];
  for (let i = 0; i <= Math.max(...compared); i++) {
    const frame = frames[i]!;
    const expected = expectedAt.get(i);
    update(everyFrame, frame);
    if (expected !== undefined || i % skip === 0) update(sparse, frame);
    if (expected === undefined) continue;
    if (shownText(everyFrame) !== expected) found.push(`${frame.time} ms: after every frame`);
    if (shownText(sparse) !== expected) found.push(`${frame.time} ms: after every ${skip}th frame`);
  }
  everyFrame.destroy();
  sparse.destroy();
  return found;
}

/** The first frame whose combo `changed` from that of the frame before it. */
function firstChange(
  frames: readonly Frame[],
  changed: (combo: number, before: number) => boolean,
): number {
  const found = frames.findIndex(
    ({ hud }, i) => i > 0 && changed(hud.combo, frames[i - 1]!.hud.combo),
  );
  if (found < 0) throw new Error('the combo of the play does not change so');
  return found;
}

/**
 * Frame indexes to compare at: the start, shortly after it, a spread over the play, and where the
 * combo first grows and first breaks (a value of the frame before is told from the frame's there).
 */
export function checkpoints(frames: readonly Frame[]): number[] {
  const count = frames.length;
  return [
    firstChange(frames, (combo, before) => combo > before),
    firstChange(frames, (combo, before) => combo < before),
    0,
    3,
    Math.floor(count * 0.2),
    Math.floor(count * 0.45),
    Math.floor(count * 0.7),
    count - 1,
  ];
}
