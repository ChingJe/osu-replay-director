/**
 * Compares what an element shows after a fresh first update with what it shows after the frames
 * before it (see `element-purity.test.ts` for why the export needs them to be the same).
 */
import type { HudElement } from '../src/render/hud/element.ts';
import { treeOf } from './display-tree.ts';
import type { Frame } from './hud-play-frames.ts';

/** What an element shows: its display and its underlay, if it has one. */
function shownBy(part: HudElement): unknown {
  return [treeOf(part.display), part.underlay === undefined ? null : treeOf(part.underlay)];
}

/** The frames an element is brought to; an update at each of them is what a drawn frame does. */
export function update(part: HudElement, frame: Frame): void {
  part.update(frame.hud, frame.time);
}

/** What an element shows now, as text, for comparing. */
export function shownText(part: HudElement): string {
  return JSON.stringify(shownBy(part));
}

/**
 * What differs at frame `at`: a fresh element updated there only, one updated at every frame up to
 * it, and one updated every `skip`th frame (a warm-up that skipped most of them). Empty when the
 * element is a function of the frame alone.
 */
export function differencesAt(
  make: () => HudElement,
  frames: readonly Frame[],
  at: number,
  skip = 37,
): string[] {
  const fresh = make();
  update(fresh, frames[at]!);
  const expected = shownText(fresh);
  const everyFrame = make();
  const sparse = make();
  for (let i = 0; i <= at; i++) {
    update(everyFrame, frames[i]!);
    if (i % skip === 0 || i === at) update(sparse, frames[i]!);
  }
  const found: string[] = [];
  if (shownText(everyFrame) !== expected) found.push('every frame');
  if (shownText(sparse) !== expected) found.push(`every ${skip}th frame`);
  for (const part of [fresh, everyFrame, sparse]) part.destroy();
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
