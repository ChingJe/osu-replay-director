/**
 * Compares what an element shows after a fresh first update with what it shows after the frames
 * before it (see `element-purity.test.ts` for why the export needs them to be the same).
 */
import type { HudElement } from '../src/render/hud/element.ts';
import { drawsInk, treeOf } from './display-tree.ts';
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
  const everyFrame = make();
  const sparse = make();
  const found: string[] = [];
  for (let i = 0; i <= Math.max(...compared); i++) {
    const frame = frames[i]!;
    const compares = compared.includes(i);
    update(everyFrame, frame);
    if (compares || i % skip === 0) update(sparse, frame);
    if (!compares) continue;
    const fresh = make();
    update(fresh, frame);
    const expected = shownText(fresh);
    fresh.destroy();
    if (shownText(everyFrame) !== expected) found.push(`${frame.time} ms: after every frame`);
    if (shownText(sparse) !== expected) found.push(`${frame.time} ms: after every ${skip}th frame`);
  }
  everyFrame.destroy();
  sparse.destroy();
  return found;
}

/** Frame indexes to compare at: the start, shortly after it, and a spread over the play. */
export function checkpoints(count: number): number[] {
  return [
    0,
    3,
    Math.floor(count * 0.2),
    Math.floor(count * 0.45),
    Math.floor(count * 0.7),
    count - 1,
  ];
}
