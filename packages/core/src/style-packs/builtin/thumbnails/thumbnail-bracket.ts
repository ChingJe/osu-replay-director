/**
 * The pieces of a thumbnail drawn in corner brackets (`ThumbnailBracket`): the ticks along the
 * line across, and the brackets round the grade and the player's picture. The other pieces
 * (the labels, the mods, the word STARS) are drawn where the base thumbnail draws them, with
 * brackets added from the same tokens.
 */

import type { BracketLine, BracketTag } from '../bracket-draw.ts';
import { brackets } from '../bracket-draw.ts';
import type { StyleNode } from '../../types.ts';

/** A frame round a box that stands `reach` px outside the box it frames. */
export interface ThumbnailFrame extends BracketLine {
  readonly reach: number;
}

/** What a thumbnail drawn in corner brackets says beyond a plain one. */
export interface ThumbnailBracket {
  /** The ticks along the line across: one every `pitch` px, a longer one every `every`th. */
  readonly ticks: {
    readonly count: number;
    readonly pitch: number;
    readonly every: number;
    /** How far above the line the ticks start, and how much higher a long one starts and ends. */
    readonly above: number;
    readonly rise: number;
    readonly long: number;
    readonly short: number;
    readonly colour: string;
  };
  /** The brackets of the labels on the line across and of a mod's plate. */
  readonly label: BracketLine;
  readonly mod: BracketLine;
  /** The player's name plate. */
  readonly name: BracketLine;
  /** The word STARS in brackets. */
  readonly word: BracketTag;
  /** The player's picture. */
  readonly avatar: ThumbnailFrame;
  /** The big grade's frame: its place and size, where the grade stands. */
  readonly grade: BracketLine & {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** The flat shade over the upper picture, which a plain thumbnail draws as a gradient. */
  readonly shade: string;
}

/** The ticks along the line across, which starts at `x` and stands at `y`. */
export function ruleTicks(tokens: ThumbnailBracket, rule: { x: number; y: number }): StyleNode {
  const { ticks } = tokens;
  const long = `mod(index, ${ticks.every}) == 0`;
  return {
    type: 'repeat',
    id: 'rule-ticks',
    count: ticks.count,
    max: ticks.count,
    x: rule.x,
    y: rule.y - ticks.above,
    width: 0,
    height: 0,
    item: {
      type: 'rect',
      id: 'rule-tick',
      x: `index * ${ticks.pitch}`,
      y: `${long} ? -${ticks.rise} : 0`,
      width: 1,
      height: `${long} ? ${ticks.long} : ${ticks.short}`,
      fill: ticks.colour,
    },
  };
}

/** The brackets round the player's picture, `size` px square. */
export function avatarBrackets(frame: ThumbnailFrame, size: number): StyleNode {
  return brackets('avatar-frame', {
    x: -frame.reach,
    y: -frame.reach,
    width: size + 2 * frame.reach,
    height: size + 2 * frame.reach,
    arm: frame.arm,
    stroke: frame.stroke,
  });
}

/** The brackets round the big grade, shown while there is a grade. */
export function gradeBrackets(tokens: ThumbnailBracket): StyleNode {
  const { grade } = tokens;
  return brackets('grade-frame', {
    x: grade.x,
    y: grade.y,
    width: grade.width,
    height: grade.height,
    arm: grade.arm,
    stroke: grade.stroke,
    visible: 'token.grade != null',
  });
}
