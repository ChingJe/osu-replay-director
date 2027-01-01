import type { StyleNode } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairBoxes, PairShape, PairType } from './geometry.ts';

/** The row of the accuracy, the combo and the misses of one play. */
export interface FigureRow {
  readonly gap: number;
  readonly children: readonly StyleNode[];
}

/** How a look draws the player whose play failed. */
export interface FailedLook {
  /** The line that says when it failed, in this look's hand, its capitals' middle at `at.y`. */
  line(tokens: SetTokens, at: FailedAt): StyleNode;
  readonly size: Readonly<Record<PairShape, number>>;
  /**
   * Where a horizontal video has the line, in px of the frame: its middle, and how far it stands
   * from the side of the player.
   */
  readonly middle: number;
  readonly margin: number;
  /** The opacity of the pp of the failed play, and of its picture. */
  readonly pp: number;
  readonly picture: number;
}

export interface FailedAt {
  readonly x: number | string;
  readonly y: number;
  readonly size: number;
}

/** How one look draws the four styles of a video of two plays. */
export interface PairDrawing {
  readonly boxes: PairBoxes;
  readonly failed: FailedLook;
  readonly describes: Readonly<Record<PairShape, Readonly<Record<PairType, string>>>>;
  /** The shapes whose song stands on a plate of its own and takes no edges. */
  readonly platedSong: readonly PairShape[];
  /** The styles whose texts all stand on plates, which need no edge behind their letters. */
  readonly platedTexts?: readonly ('playerInfo' | 'accuracy')[];
  /** Its comparison is written on the picture itself, so its letters take the edge of the look. */
  readonly bareComparison?: true;
  /** The player of a vertical video is drawn from one side or the other too. */
  readonly mirrored?: true;
  /** The styles of a vertical video differ by side too: each play has colours of its own. */
  readonly sidedVertical?: true;
  /** The values of the comparison beside those every look has. */
  vars?(shape: PairShape): Readonly<Record<string, string>>;
  comparison(tokens: SetTokens, shape: PairShape): StyleNode[];
  player(tokens: SetTokens, shape: PairShape): StyleNode[];
  figures(tokens: SetTokens, shape: PairShape): FigureRow;
  song(tokens: SetTokens, shape: PairShape): StyleNode[];
}
