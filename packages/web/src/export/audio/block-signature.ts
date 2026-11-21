/**
 * What each block of a mix (a second of it) is made of, so that two plans can be compared block
 * by block: the sound of a block is a function of the cues that sound in it (each by all that is
 * in it and in the file it plays), their order, and the part of the master curve over it. Two
 * blocks with the same parts are the same samples, which is what lets a mix that was measured
 * once be measured again from the first block that an edit changed.
 */

import type { GainCurve } from '@ord/core';
import type { CueSpan } from './mix-render.ts';

/** What the blocks of one plan are made of. */
export interface BlockSignature {
  /** The cues that sound in the plan, each as text of all that its sound depends on. */
  readonly cues: readonly string[];
  /** For each block, which cues (indexes into `cues`) sound in it, in the order they are added up. */
  readonly members: readonly (readonly number[])[];
  /** For each block, the rest of what it is made of: the master curve over it and its length. */
  readonly rest: readonly string[];
}

/**
 * The part of `curve` that the gains of the frames [`first`, `end`) come from: the points among
 * them and the one before and the one after. Frames are at `msPerFrame`.
 */
function curveSlice(curve: GainCurve, first: number, end: number, msPerFrame: number): string {
  const from = first * msPerFrame;
  const to = end * msPerFrame;
  let before = -1;
  let after = curve.length;
  for (let i = 0; i < curve.length; i++) {
    if (curve[i]!.at <= from) before = i;
    if (curve[i]!.at > to) {
      after = i;
      break;
    }
  }
  return JSON.stringify([
    before < 0,
    after >= curve.length,
    curve.slice(Math.max(0, before), after + 1),
  ]);
}

/**
 * The signature of a mix `frames` long, in blocks of `grid` frames, of the cues `spans` (as the
 * renderer has them; `keyOf` says what each one's sound depends on besides its place in the plan:
 * the file it plays) and the master curve.
 */
export function blockSignature(
  spans: readonly CueSpan[],
  master: GainCurve,
  frames: number,
  grid: number,
  msPerFrame: number,
  keyOf: (span: CueSpan) => string,
): BlockSignature {
  const count = Math.ceil(frames / grid);
  const members: number[][] = Array.from({ length: count }, () => []);
  const cues = spans.map(keyOf);
  spans.forEach((span, index) => {
    const last = Math.min(count - 1, Math.floor((span.end - 1) / grid));
    for (let b = Math.max(0, Math.floor(span.first / grid)); b <= last; b++)
      members[b]!.push(index);
  });
  const rest = members.map((_, b) => {
    const first = b * grid;
    const end = Math.min(frames, first + grid);
    return `${end - first}|${curveSlice(master, first, end, msPerFrame)}`;
  });
  return { cues, members, rest };
}

/** Where two signatures differ: the first and the last block that is not the same (-1: none). */
export interface Difference {
  readonly first: number;
  readonly last: number;
}

/** Compares block `b` of `a` and of `c`, by what the blocks are made of. */
function sameBlock(
  a: BlockSignature,
  c: BlockSignature,
  b: number,
  ids: Map<string, number>,
): boolean {
  if (a.rest[b] !== c.rest[b]) return false;
  const left = a.members[b]!;
  const right = c.members[b]!;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (ids.get(a.cues[left[i]!]!) !== ids.get(c.cues[right[i]!]!)) return false;
  }
  return true;
}

/**
 * How `a` and `b` differ over the blocks both have: the first and the last block that is not the
 * same. When `a` and `b` have not the same number of blocks, the blocks that only one has are not
 * compared (the caller looks at the lengths).
 */
export function compareSignatures(a: BlockSignature, b: BlockSignature): Difference {
  // The cues of both by what they are made of: equal text, equal number.
  const ids = new Map<string, number>();
  for (const text of [...a.cues, ...b.cues]) if (!ids.has(text)) ids.set(text, ids.size);
  const both = Math.min(a.members.length, b.members.length);
  let first = -1;
  let last = -1;
  for (let block = 0; block < both; block++) {
    if (sameBlock(a, b, block, ids)) continue;
    if (first < 0) first = block;
    last = block;
  }
  return { first, last };
}
