/**
 * The tokens of a card look that draws in corner brackets: the sizes of the brackets round each
 * piece and the few shapes only that look has, over the shapes of a plain look (`CardTokens`).
 * The parts read them where they draw the piece a number belongs to; a look without these tokens
 * draws as its plain tokens say.
 */

import type { BracketLine, BracketTag } from '../bracket-draw.ts';

/** A chip filled with the colour of a rating, in brackets, round a figure. */
export interface BracketChip extends BracketLine {
  readonly pad: readonly [number, number, number, number];
  /** The height of the figure inside it, and its size. */
  readonly content: number;
  readonly size: number;
  /** How much of the rating's colour is mixed into the dark `plate` that fills it. */
  readonly mix: number;
  /** A fill, the colour of the figure and of the brackets of its own, in place of the rating's. */
  readonly own?: { readonly fill: string; readonly ink: string };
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

export interface CardBracket {
  readonly banner: BracketFrame;
  readonly avatar: BracketFrame;
  /** The small label (the country code): its brackets, the room right of the text and the text's own size and weight. */
  readonly label: BracketLine & {
    readonly pad: number;
    readonly size: number;
    readonly weight: number;
  };
  /** The score tag and the large labels (pp, FAILED). */
  readonly scoreTag: BracketTag & { readonly content: number };
  readonly bigLabel: BracketTag & { readonly content: number };
  readonly caption: BracketTag;
  readonly panel: BracketLine;
  /** The plays per month as steps: the line's width. */
  readonly steps: { readonly width: number };
  /** The dots between the facts: their side. */
  readonly dots: { readonly side: number };
  readonly rule: string;
  readonly picture: BracketFrame;
  readonly thumb: BracketFrame;
  readonly chips: { readonly results: BracketChip; readonly beatmap: BracketChip };
  readonly ticks: TickBars;
  readonly thinBars: {
    readonly track: string;
    readonly fill: string;
    readonly y: number;
    readonly height: number;
  };
  readonly grade: ReticleGrade;
  readonly counts: BracketLine & { readonly colour: string; readonly x: number };
  readonly dark: string;
}
