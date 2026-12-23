import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBoxes } from './geometry.ts';

/** What a counter (the combo, the pp) says and how it moves; a drawing says where and how large. */
export interface VerticalCounter {
  readonly side: 'left' | 'right';
  readonly value: string;
  readonly unit: string;
  /** An expression: whether the second number is there. */
  readonly second: string;
  readonly label: string;
  readonly secondValue: string;
  /** The animation of the numbers when the value rises. */
  readonly pop?: Record<string, unknown>;
  /** The animation `break` of the number, or of the plate in a set whose plate flashes. */
  readonly flash?: Record<string, unknown>;
}

/**
 * How a look draws the styles for vertical videos: the nodes of each in its box. The data, the
 * options and the variables they read are the same in every look (`manifests.ts`).
 */
export interface VerticalDrawing {
  readonly boxes: VerticalBoxes;
  /** What the packs say about themselves. */
  readonly describes: Readonly<Record<keyof VerticalBoxes, string>>;
  /** More options of the player, and more animations of the combo, for a drawing that moves more. */
  readonly playerParams?: readonly StyleParam[];
  readonly comboKeyframes?: NonNullable<StylePackManifest['keyframes']>;
  song(tokens: SetTokens): StyleNode[];
  player(tokens: SetTokens): StyleNode[];
  counter(tokens: SetTokens, counter: VerticalCounter): StyleNode[];
  rank(tokens: SetTokens): StyleNode[];
}
