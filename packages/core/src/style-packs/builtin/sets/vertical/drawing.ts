import type { StyleNode, StylePackManifest, StyleParam } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalBoxes } from './geometry.ts';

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

export interface VerticalDrawing {
  readonly boxes: VerticalBoxes;
  readonly describes: Readonly<Record<keyof VerticalBoxes, string>>;
  readonly playerParams?: readonly StyleParam[];
  readonly comboKeyframes?: NonNullable<StylePackManifest['keyframes']>;
  song(tokens: SetTokens): StyleNode[];
  player(tokens: SetTokens): StyleNode[];
  counter(tokens: SetTokens, counter: VerticalCounter): StyleNode[];
  rank(tokens: SetTokens): StyleNode[];
}
