/**
 * The tokens of a card look that draws in corner brackets: the brackets of the kinds that draw a
 * piece in them (a label, the grade, the counts) and the pieces only that look has (`CardBracket`),
 * over the shapes of a plain look (`CardTokens`).
 */

import type { BracketLine, BracketTag } from '../bracket-draw.ts';

/**
 * A chip in brackets round the figure of a rating: `mix`: filled with `dark` with `mix` of the
 * rating's colour mixed into it, the figure in the text colour and the brackets in the accent;
 * `own`: filled with `fill` whatever the rating, the figure and the brackets in `ink`.
 */
export type BracketChip =
  | (BracketChipShape & { readonly kind: 'mix'; readonly mix: number; readonly dark: string })
  | (BracketChipShape & { readonly kind: 'own'; readonly fill: string; readonly ink: string });

/** What every chip in brackets has: the room round the figure, and the figure's height and size. */
interface BracketChipShape extends BracketLine {
  readonly pad: readonly [number, number, number, number];
  readonly content: number;
  readonly size: number;
}

/** A picture in brackets: how far they stand outside it. */
export interface BracketFrame extends BracketLine {
  readonly reach: number;
}

/** The four small bars of the beatmap's difficulty drawn as ticks, in the bar's own colour. */
export interface TickBars {
  readonly count: number;
  readonly width: number;
  readonly tick: { readonly pitch: number; readonly width: number; readonly height: number };
  /** The ticks stand this far below the top of the track they replace. */
  readonly drop: number;
  /** The share of a tick's colour an unlit tick shows. */
  readonly unlit: number;
}

/** The grade as a square picture in brackets with a reticle round the letter. */
export interface ReticleGrade {
  readonly frame: BracketFrame;
  readonly reticle: {
    readonly radius: number;
    readonly ticks: number;
    readonly long: number;
    readonly short: number;
  };
  readonly letterSize: number;
  readonly letterWeight: number;
  /** The word GRADE inside the frame's top left corner: its place from the picture's corner and its size. */
  readonly tag: { readonly x: number; readonly y: number; readonly size: number };
}

/**
 * The labels of a look in brackets (`LabelTokens.kind` `bracket`): the small label (the country
 * code) with its brackets, the room right of the text and the text's own size and weight; the
 * score tag and the large labels (pp, FAILED).
 */
export interface LabelBrackets {
  readonly small: BracketLine & {
    readonly pad: number;
    readonly size: number;
    readonly weight: number;
  };
  readonly scoreTag: BracketTag & { readonly content: number };
  readonly bigLabel: BracketTag & { readonly content: number };
}

/** The brackets round each count of the judgements, in `colour`, the figures `x` px in from them. */
export type BracketCounts = BracketLine & { readonly colour: string; readonly x: number };

/** What the look adds to draw the pictures and the star ratings in brackets. */
export interface CardBracket {
  readonly kind: 'bracket';
  readonly picture: BracketFrame;
  readonly thumb: BracketFrame;
  readonly chips: { readonly results: BracketChip; readonly beatmap: BracketChip };
}
