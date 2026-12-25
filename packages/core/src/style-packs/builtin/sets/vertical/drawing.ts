import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { SetBox } from '../geometry.ts';
import type { VerticalBoxes } from './geometry.ts';
import type { LaneShape } from './sides.ts';

export interface VerticalCounter {
  readonly side: 'left' | 'right';
  readonly value: string;
  readonly unit: string;
  /** An expression: whether the second number is there. */
  readonly second: string;
  readonly label: string;
  readonly secondValue: string;
  readonly pop?: Record<string, unknown>;
  /** The animation `break` of the number, or of the plate in a set whose plate flashes. */
  readonly flash?: Record<string, unknown>;
}

/** The sizes a look draws a counter's number at. */
export interface Figures {
  /** Beside a second number. */
  readonly size: number;
  /** The largest at which no number of four digits is made smaller, in the look's fonts. */
  readonly fits: number;
}

export interface VerticalDrawing {
  readonly boxes: VerticalBoxes;
  readonly describes: Readonly<Record<keyof VerticalBoxes, string>>;
  readonly playerParams?: readonly StyleParam[];
  /** Its pp and its place can be drawn as gems, which their styles offer as an option. */
  readonly gems?: true;
  /** `playerFitVars` of the look's player. */
  readonly playerVars: Readonly<Record<string, string>>;
  readonly comboKeyframes?: NonNullable<StylePackManifest['keyframes']>;
  readonly comboFigures: Figures;
  song(tokens: SetTokens): StyleNode[];
  player(tokens: SetTokens): StyleNode[];
  counter(tokens: SetTokens, counter: VerticalCounter): StyleNode[];
  rank(tokens: SetTokens): StyleNode[];
  /** Left out by a look whose horizontal accuracy serves a vertical video too. */
  readonly accuracy?: {
    readonly box: SetBox;
    readonly describes: string;
    draw(tokens: SetTokens): StyleNode[];
  };
  /** The counts of the judgements under each other, in a box of `SIDE`. */
  counts(tokens: SetTokens): StyleNode[];
  readonly lanes: LaneShape;
  /** A lane for each key of the play, in a box of `SIDE`. */
  keys(tokens: SetTokens): StyleNode[];
}
